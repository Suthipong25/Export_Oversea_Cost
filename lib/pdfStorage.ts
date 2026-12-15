import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// ใช้บนฝั่ง server เท่านั้น (ต้องใช้ SUPABASE_SERVICE_ROLE_KEY)
export const PDF_BUCKET = 'rate-pdfs';
export const PDF_UPLOAD_PREFIX = 'uploads/';
// Gemini รับ inlineData รวมทั้ง request ได้ ~20 MB และ base64 ทำให้ขนาดโต ~33% จึงจำกัดไฟล์ไว้ 14 MB
export const MAX_PDF_BYTES = 14 * 1024 * 1024;

let adminClient: SupabaseClient | null = null;
let bucketReady = false;

export function getSupabaseAdmin(): SupabaseClient {
  if (adminClient) return adminClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('ยังไม่ได้ตั้งค่า NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY บนเซิร์ฟเวอร์');
  }
  adminClient = createClient(url, serviceKey, { auth: { persistSession: false } });
  return adminClient;
}

// สร้าง bucket แบบ private ให้อัตโนมัติถ้ายังไม่มี (จำกัดชนิดไฟล์และขนาดที่ฝั่ง Supabase ด้วย)
export async function ensurePdfBucket(): Promise<void> {
  if (bucketReady) return;
  const supabase = getSupabaseAdmin();
  const { data } = await supabase.storage.getBucket(PDF_BUCKET);
  if (!data) {
    const { error } = await supabase.storage.createBucket(PDF_BUCKET, {
      public: false,
      fileSizeLimit: MAX_PDF_BYTES,
      allowedMimeTypes: ['application/pdf']
    });
    if (error && !/already exists/i.test(error.message)) {
      throw new Error(`สร้าง Storage bucket ไม่สำเร็จ: ${error.message}`);
    }
  }
  bucketReady = true;
}

// อนุญาตเฉพาะ path ที่ระบบออกให้เอง กันการสั่งอ่าน/ลบไฟล์อื่นใน bucket
export function isValidUploadPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.startsWith(PDF_UPLOAD_PREFIX) &&
    /^uploads\/[0-9a-f-]{36}\.pdf$/i.test(path)
  );
}
