import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { ensurePdfBucket, getStorageAdmin, MAX_PDF_BYTES, PDF_BUCKET, PDF_UPLOAD_PREFIX } from '@/lib/pdfStorage';

/**
 * API Endpoint: POST /api/pdf-upload-url
 * ออก signed upload URL ให้ browser อัปโหลด PDF ขึ้น Supabase Storage โดยตรง
 * (เลี่ยงเพดาน request body ~4.5 MB ของ Vercel function)
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { fileName?: unknown; size?: unknown };
    const fileName = typeof body.fileName === 'string' ? body.fileName : '';
    const size = Number(body.size);

    if (!fileName.toLowerCase().endsWith('.pdf')) {
      return NextResponse.json({ error: 'รองรับเฉพาะไฟล์ .pdf' }, { status: 400 });
    }
    if (!Number.isFinite(size) || size <= 0) {
      return NextResponse.json({ error: 'ขนาดไฟล์ไม่ถูกต้อง' }, { status: 400 });
    }
    if (size > MAX_PDF_BYTES) {
      return NextResponse.json(
        { error: `ไฟล์ใหญ่เกินไป (${(size / 1024 / 1024).toFixed(1)} MB) รองรับสูงสุด ${MAX_PDF_BYTES / 1024 / 1024} MB` },
        { status: 413 }
      );
    }

    await ensurePdfBucket();
    const path = `${PDF_UPLOAD_PREFIX}${randomUUID()}.pdf`;
    const { data, error } = await getStorageAdmin().storage.from(PDF_BUCKET).createSignedUploadUrl(path);
    if (error || !data) {
      throw new Error(`ออก URL สำหรับอัปโหลดไม่สำเร็จ: ${error?.message || 'unknown error'}`);
    }

    return NextResponse.json({ bucket: PDF_BUCKET, path: data.path, token: data.token });
  } catch (error: unknown) {
    console.error('Error creating PDF upload URL:', error);
    const message = error instanceof Error ? error.message : 'Failed to create upload URL';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
