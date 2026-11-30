import { NextResponse } from 'next/server';
import { deleteS3Object } from '@/lib/s3';
import { createClient } from '@/lib/supabase-server';

export async function DELETE(
  request: Request,
  props: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await props.params;

    if (!id) {
      return NextResponse.json(
        { error: 'Document ID is required' },
        { status: 400 }
      );
    }

    const supabase = await createClient();

    // Get document
    const { data: document, error: fetchError } = await supabase
      .from('employee_documents')
      .select('*')
      .eq('id', id)
      .single();

    if (fetchError || !document) {
      console.error('Document not found:', fetchError);

      return NextResponse.json(
        { error: 'Document not found' },
        { status: 404 }
      );
    }

    // Delete database record
    const { error: deleteError } = await supabase
      .from('employee_documents')
      .delete()
      .eq('id', id);

    if (deleteError) {
      console.error('Database delete error:', deleteError);

      return NextResponse.json(
        { error: deleteError.message },
        { status: 500 }
      );
    }

    // Delete S3 file.
    // Joining documents may share their original source asset.
    if (document.s3_key && !document.source_joining_document_id) {
      try {
        await deleteS3Object(document.s3_key);
      } catch (s3Error) {
        console.error('S3 delete error:', s3Error);
      }
    }

    return NextResponse.json({
      message: 'Document deleted successfully',
    });
  } catch (error: unknown) {
    console.error(
      'API Error in DELETE /api/documents/[id]:',
      error
    );

    const message = error instanceof Error ? error.message : 'Internal server error';

    return NextResponse.json(
      {
        error: message,
      },
      { status: 500 }
    );
  }
}