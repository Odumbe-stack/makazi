import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth, DecodedIdToken } from 'firebase-admin/auth';
import { z } from 'zod';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (!getApps().length) {
  initializeApp({
    projectId: firebaseConfig.projectId,
  });
}

const adminAuth = getAuth();

interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ code: 'UNAUTHORIZED', message: 'Missing authentication token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ code: 'INVALID_TOKEN', message: 'Invalid or expired authentication token.' });
  }
};

// In-memory idempotency & Daraja STK transaction registry
interface MpesaTransactionState {
  checkoutRequestId: string;
  merchantRequestId: string;
  paymentId: string;
  tenancyId: string;
  phoneNumber: string;
  amount: number;
  status: 'pending' | 'confirmed' | 'failed' | 'cancelled';
  mpesaReceiptNumber: string;
  resultCode: number | null;
  resultDesc: string;
  mode: 'live' | 'sandbox';
  createdAt: string;
  updatedAt: string;
}

interface CallbackAuditEntry {
  id: string;
  checkoutRequestId: string;
  mpesaReceiptNumber: string;
  resultCode: number;
  outcome: 'processed' | 'duplicate_ignored' | 'rejected';
  detail: string;
  receivedAt: string;
}

const mpesaTransactions = new Map<string, MpesaTransactionState>();
const processedReceipts = new Set<string>();
const callbackAuditTrail: CallbackAuditEntry[] = [];

function normalizeKenyanPhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('254') && digits.length === 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return `254${digits.slice(1)}`;
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) return `254${digits}`;
  return null;
}

function generateMpesaReceipt(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 8; i += 1) {
    suffix += chars[crypto.randomInt(0, chars.length)];
  }
  return `UK${suffix}`;
}

async function initiateLiveDarajaStkPush(params: {
  phoneNumber: string;
  amount: number;
  accountReference: string;
  transactionDesc: string;
}): Promise<{ checkoutRequestId: string; merchantRequestId: string }> {
  const env = process.env.DARAJA_ENV === 'production' ? 'api' : 'sandbox';
  const baseUrl = `https://${env}.safaricom.co.ke`;
  const consumerKey = process.env.DARAJA_CONSUMER_KEY!;
  const consumerSecret = process.env.DARAJA_CONSUMER_SECRET!;
  const shortcode = process.env.DARAJA_SHORTCODE!;
  const passkey = process.env.DARAJA_PASSKEY!;
  const callbackUrl =
    process.env.DARAJA_CALLBACK_URL ||
    `${process.env.APP_URL || 'http://localhost:3000'}/api/v1/payments/mpesa/callback`;

  const authString = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
  const tokenRes = await fetch(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${authString}` },
  });
  if (!tokenRes.ok) {
    throw new Error('Unable to authenticate with Safaricom Daraja API.');
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new Error('Missing Daraja access token.');
  }

  const now = new Date();
  const timestamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');

  const stkRes = await fetch(`${baseUrl}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenJson.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: 'CustomerPayBillOnline',
      Amount: Math.round(params.amount),
      PartyA: params.phoneNumber,
      PartyB: shortcode,
      PhoneNumber: params.phoneNumber,
      CallBackURL: callbackUrl,
      AccountReference: params.accountReference.slice(0, 12),
      TransactionDesc: params.transactionDesc.slice(0, 13),
    }),
  });

  const stkJson = (await stkRes.json()) as {
    CheckoutRequestID?: string;
    MerchantRequestID?: string;
    errorMessage?: string;
  };
  if (!stkRes.ok || !stkJson.CheckoutRequestID) {
    throw new Error(stkJson.errorMessage || 'Daraja STK Push request rejected.');
  }

  return {
    checkoutRequestId: stkJson.CheckoutRequestID,
    merchantRequestId: stkJson.MerchantRequestID || `MR-${Date.now()}`,
  };
}

function processDarajaCallback(payload: {
  checkoutRequestId: string;
  merchantRequestId?: string;
  resultCode: number;
  resultDesc: string;
  mpesaReceiptNumber?: string;
  amount?: number;
}) {
  const existingTx = mpesaTransactions.get(payload.checkoutRequestId);
  const nowIso = new Date().toISOString();

  if (!existingTx) {
    const entry: CallbackAuditEntry = {
      id: `CB-${Date.now()}`,
      checkoutRequestId: payload.checkoutRequestId,
      mpesaReceiptNumber: payload.mpesaReceiptNumber || '',
      resultCode: payload.resultCode,
      outcome: 'rejected',
      detail: 'Unknown CheckoutRequestID quarantined.',
      receivedAt: nowIso,
    };
    callbackAuditTrail.unshift(entry);
    return { outcome: 'rejected' as const, entry };
  }

  // Idempotency guard (BR-013 / FR-041): Already finalized transactions are never double-credited
  if (existingTx.status === 'confirmed') {
    const entry: CallbackAuditEntry = {
      id: `CB-${Date.now()}-${crypto.randomInt(100, 999)}`,
      checkoutRequestId: payload.checkoutRequestId,
      mpesaReceiptNumber: existingTx.mpesaReceiptNumber,
      resultCode: payload.resultCode,
      outcome: 'duplicate_ignored',
      detail: 'Duplicate callback quarantined: transaction already confirmed and allocated.',
      receivedAt: nowIso,
    };
    callbackAuditTrail.unshift(entry);
    return { outcome: 'duplicate_ignored' as const, transaction: existingTx, entry };
  }

  if (payload.resultCode === 0) {
    const receipt = payload.mpesaReceiptNumber?.trim() || generateMpesaReceipt();
    if (processedReceipts.has(receipt)) {
      const entry: CallbackAuditEntry = {
        id: `CB-${Date.now()}-${crypto.randomInt(100, 999)}`,
        checkoutRequestId: payload.checkoutRequestId,
        mpesaReceiptNumber: receipt,
        resultCode: payload.resultCode,
        outcome: 'duplicate_ignored',
        detail: `Duplicate M-Pesa receipt ${receipt} quarantined without crediting.`,
        receivedAt: nowIso,
      };
      callbackAuditTrail.unshift(entry);
      return { outcome: 'duplicate_ignored' as const, transaction: existingTx, entry };
    }

    if (typeof payload.amount === 'number' && Math.round(payload.amount) !== Math.round(existingTx.amount)) {
      const entry: CallbackAuditEntry = {
        id: `CB-${Date.now()}-${crypto.randomInt(100, 999)}`,
        checkoutRequestId: payload.checkoutRequestId,
        mpesaReceiptNumber: receipt,
        resultCode: payload.resultCode,
        outcome: 'rejected',
        detail: `Callback amount mismatch (expected ${existingTx.amount}, got ${payload.amount}).`,
        receivedAt: nowIso,
      };
      callbackAuditTrail.unshift(entry);
      return { outcome: 'rejected' as const, entry };
    }

    processedReceipts.add(receipt);
    existingTx.status = 'confirmed';
    existingTx.mpesaReceiptNumber = receipt;
    existingTx.resultCode = 0;
    existingTx.resultDesc = payload.resultDesc || 'The service request is processed successfully.';
    existingTx.updatedAt = nowIso;
    mpesaTransactions.set(existingTx.checkoutRequestId, existingTx);

    const entry: CallbackAuditEntry = {
      id: `CB-${Date.now()}-${crypto.randomInt(100, 999)}`,
      checkoutRequestId: existingTx.checkoutRequestId,
      mpesaReceiptNumber: receipt,
      resultCode: 0,
      outcome: 'processed',
      detail: `Confirmed payment ${receipt} for KSh ${existingTx.amount.toLocaleString()}.`,
      receivedAt: nowIso,
    };
    callbackAuditTrail.unshift(entry);
    return { outcome: 'processed' as const, transaction: existingTx, entry };
  }

  // Non-zero ResultCode (1032 = user cancelled, 1037 = timeout, etc.)
  existingTx.status = payload.resultCode === 1032 ? 'cancelled' : 'failed';
  existingTx.resultCode = payload.resultCode;
  existingTx.resultDesc = payload.resultDesc || 'Payment request was not completed.';
  existingTx.updatedAt = nowIso;
  mpesaTransactions.set(existingTx.checkoutRequestId, existingTx);

  const entry: CallbackAuditEntry = {
    id: `CB-${Date.now()}-${crypto.randomInt(100, 999)}`,
    checkoutRequestId: existingTx.checkoutRequestId,
    mpesaReceiptNumber: '',
    resultCode: payload.resultCode,
    outcome: 'processed',
    detail: `Uncredited outcome (${existingTx.status}): ${existingTx.resultDesc}`,
    receivedAt: nowIso,
  };
  callbackAuditTrail.unshift(entry);
  return { outcome: 'processed' as const, transaction: existingTx, entry };
}

const stkPushSchema = z.object({
  tenancyId: z.string().min(1).max(128),
  paymentId: z.string().min(1).max(128),
  unitCode: z.string().min(1).max(32),
  phoneNumber: z.string().min(9).max(20),
  amount: z.number().positive().max(10_000_000),
});

const simulateCallbackSchema = z.object({
  checkoutRequestId: z.string().min(1).max(128),
  scenario: z.enum(['success', 'cancelled', 'timeout', 'duplicate_replay']),
});

const darajaWebhookSchema = z.object({
  Body: z.object({
    stkCallback: z.object({
      MerchantRequestID: z.string().optional(),
      CheckoutRequestID: z.string().min(1),
      ResultCode: z.number(),
      ResultDesc: z.string(),
      CallbackMetadata: z
        .object({
          Item: z.array(
            z.object({
              Name: z.string(),
              Value: z.union([z.string(), z.number()]).optional(),
            })
          ),
        })
        .optional(),
    }),
  }),
});

const uploadSchema = z.object({
  filename: z.string().min(1).max(160),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  dataBase64: z.string().min(1).max(7_500_000),
});

const MIME_TO_EXT: Record<'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf', string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

function matchesMagicBytes(buf: Buffer, mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'): boolean {
  if (buf.length < 8) return false;
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'application/pdf') {
    return buf.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return false;
}

async function startServer() {
  const app = express();
  const uploadsDir = path.resolve(__dirname, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });

  // Authenticated attachment upload (max 5MB decoded, allowlisted MIME + magic bytes)
  app.post('/api/v1/uploads', express.json({ limit: '8mb' }), requireAuth, async (req: AuthRequest, res: Response) => {
    const parsed = uploadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_UPLOAD',
        message: 'Provide a valid JPG, PNG, WebP, or PDF file payload.',
      });
      return;
    }

    const { mimeType, dataBase64 } = parsed.data;
    const stripped = dataBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    const buffer = Buffer.from(stripped, 'base64');

    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
      res.status(413).json({
        code: 'FILE_TOO_LARGE',
        message: 'Uploaded files must be between 1 byte and 5 MB.',
      });
      return;
    }

    if (!matchesMagicBytes(buffer, mimeType)) {
      res.status(422).json({
        code: 'MIME_MISMATCH',
        message: 'File content does not match the declared image or PDF format.',
      });
      return;
    }

    const ext = MIME_TO_EXT[mimeType];
    const safeFilename = `att-${Date.now()}-${crypto.randomUUID()}.${ext}`;
    const targetPath = path.resolve(uploadsDir, safeFilename);
    if (!targetPath.startsWith(uploadsDir + path.sep)) {
      res.status(400).json({ code: 'INVALID_PATH', message: 'Invalid storage destination.' });
      return;
    }

    try {
      await fs.promises.writeFile(targetPath, buffer);
      res.status(201).json({
        url: `/api/v1/uploads/${safeFilename}`,
        filename: safeFilename,
        mimeType,
        sizeBytes: buffer.length,
      });
    } catch {
      res.status(500).json({ code: 'STORAGE_ERROR', message: 'Failed to store uploaded file.' });
    }
  });

  app.get('/api/v1/uploads/:filename', (req: Request, res: Response) => {
    const rawName = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_-]+\.(jpg|png|webp|pdf)$/.test(rawName)) {
      res.status(400).json({ code: 'INVALID_FILENAME', message: 'Invalid attachment identifier.' });
      return;
    }
    const targetPath = path.resolve(uploadsDir, rawName);
    if (!targetPath.startsWith(uploadsDir + path.sep)) {
      res.status(403).json({ code: 'FORBIDDEN', message: 'Access denied.' });
      return;
    }
    if (!fs.existsSync(targetPath)) {
      res.status(404).json({ code: 'NOT_FOUND', message: 'Attachment not found.' });
      return;
    }

    const ext = path.extname(rawName).slice(1).toLowerCase();
    const contentType = EXT_TO_MIME[ext] || 'application/octet-stream';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('Content-Disposition', `inline; filename="${rawName}"`);
    res.sendFile(targetPath);
  });

  app.use(express.json({ limit: '256kb' }));

  app.get('/api/v1/health', (_req, res) => {
    const darajaConfigured = Boolean(
      process.env.DARAJA_CONSUMER_KEY &&
        process.env.DARAJA_CONSUMER_SECRET &&
        process.env.DARAJA_SHORTCODE &&
        process.env.DARAJA_PASSKEY
    );
    res.json({
      status: 'ok',
      darajaMode: darajaConfigured ? 'live' : 'sandbox',
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/v1/payments/mpesa/stk-push', requireAuth, async (req: AuthRequest, res: Response) => {
    const parsed = stkPushSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        message: 'Provide a valid tenancy, phone number, and positive KES amount.',
      });
      return;
    }

    const formattedPhone = normalizeKenyanPhone(parsed.data.phoneNumber);
    if (!formattedPhone) {
      res.status(422).json({
        code: 'INVALID_PHONE',
        message: 'Use a valid Kenyan M-Pesa phone number (e.g. 0712345678 or 254712345678).',
      });
      return;
    }

    const darajaConfigured = Boolean(
      process.env.DARAJA_CONSUMER_KEY &&
        process.env.DARAJA_CONSUMER_SECRET &&
        process.env.DARAJA_SHORTCODE &&
        process.env.DARAJA_PASSKEY
    );

    try {
      let checkoutRequestId = `ws_CO_${Date.now()}_${crypto.randomInt(1000, 9999)}`;
      let merchantRequestId = `MR_${Date.now()}_${crypto.randomInt(100, 999)}`;
      let mode: 'live' | 'sandbox' = 'sandbox';

      if (darajaConfigured) {
        const liveResult = await initiateLiveDarajaStkPush({
          phoneNumber: formattedPhone,
          amount: parsed.data.amount,
          accountReference: parsed.data.unitCode,
          transactionDesc: `Rent ${parsed.data.unitCode}`,
        });
        checkoutRequestId = liveResult.checkoutRequestId;
        merchantRequestId = liveResult.merchantRequestId;
        mode = 'live';
      }

      const nowIso = new Date().toISOString();
      const txState: MpesaTransactionState = {
        checkoutRequestId,
        merchantRequestId,
        paymentId: parsed.data.paymentId,
        tenancyId: parsed.data.tenancyId,
        phoneNumber: formattedPhone,
        amount: Math.round(parsed.data.amount),
        status: 'pending',
        mpesaReceiptNumber: '',
        resultCode: null,
        resultDesc: 'STK Push accepted. Awaiting customer PIN confirmation.',
        mode,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      mpesaTransactions.set(checkoutRequestId, txState);

      res.status(201).json({
        mode,
        checkoutRequestId,
        merchantRequestId,
        phoneNumber: formattedPhone,
        status: 'pending',
        message:
          mode === 'live'
            ? 'STK Push sent to your phone. Enter your M-Pesa PIN to confirm.'
            : 'Sandbox STK Push initiated. Awaiting Daraja callback confirmation before crediting rent.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to initiate M-Pesa STK Push.';
      res.status(502).json({ code: 'DARAJA_ERROR', message });
    }
  });

  // Public Daraja webhook callback endpoint with idempotency protection
  app.post('/api/v1/payments/mpesa/callback', (req: Request, res: Response) => {
    const parsed = darajaWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_CALLBACK', message: 'Invalid Daraja callback payload.' });
      return;
    }

    const cb = parsed.data.Body.stkCallback;
    const items = cb.CallbackMetadata?.Item || [];
    const receiptItem = items.find((i) => i.Name === 'MpesaReceiptNumber');
    const amountItem = items.find((i) => i.Name === 'Amount');

    const result = processDarajaCallback({
      checkoutRequestId: cb.CheckoutRequestID,
      merchantRequestId: cb.MerchantRequestID,
      resultCode: cb.ResultCode,
      resultDesc: cb.ResultDesc,
      mpesaReceiptNumber: receiptItem?.Value ? String(receiptItem.Value) : undefined,
      amount: amountItem?.Value ? Number(amountItem.Value) : undefined,
    });

    res.status(200).json({
      ResultCode: 0,
      ResultDesc: 'Accepted',
      outcome: result.outcome,
      transaction: 'transaction' in result ? result.transaction : null,
    });
  });

  // Sandbox verification helper allowing authorized users to test Appendix B callback states
  app.post('/api/v1/payments/mpesa/simulate-callback', requireAuth, (req: AuthRequest, res: Response) => {
    const parsed = simulateCallbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Invalid simulation parameters.' });
      return;
    }

    const { checkoutRequestId, scenario } = parsed.data;
    const existingTx = mpesaTransactions.get(checkoutRequestId);
    if (!existingTx) {
      res.status(404).json({ code: 'NOT_FOUND', message: 'Pending STK Push request not found on server.' });
      return;
    }

    if (scenario === 'success' || scenario === 'duplicate_replay') {
      const result = processDarajaCallback({
        checkoutRequestId,
        resultCode: 0,
        resultDesc: 'The service request is processed successfully.',
        mpesaReceiptNumber: existingTx.mpesaReceiptNumber || generateMpesaReceipt(),
        amount: existingTx.amount,
      });
      res.json(result);
      return;
    }

    if (scenario === 'cancelled') {
      const result = processDarajaCallback({
        checkoutRequestId,
        resultCode: 1032,
        resultDesc: 'Request cancelled by user on handset.',
      });
      res.json(result);
      return;
    }

    const result = processDarajaCallback({
      checkoutRequestId,
      resultCode: 1037,
      resultDesc: 'DS timeout user cannot be reached.',
    });
    res.json(result);
  });

  app.get('/api/v1/payments/mpesa/status/:checkoutRequestId', requireAuth, (req: AuthRequest, res: Response) => {
    const checkoutRequestId = String(req.params.checkoutRequestId || '');
    const tx = mpesaTransactions.get(checkoutRequestId);
    if (!tx) {
      res.status(404).json({ code: 'NOT_FOUND', message: 'Transaction not found.' });
      return;
    }
    res.json({ transaction: tx });
  });

  app.get('/api/v1/mpesa/callback-logs', requireAuth, (_req: AuthRequest, res: Response) => {
    res.json({ logs: callbackAuditTrail.slice(0, 25) });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Makazi RMS server running on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
