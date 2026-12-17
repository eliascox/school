import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import * as bootstrapHandler from '@/lib/apiHandlers/workspaceBootstrapHandler';
import * as mutateHandler from '@/lib/apiHandlers/workspaceMutateHandler';
import * as migrateHandler from '@/lib/apiHandlers/workspaceMigrateHandler';

type RouteContext = {
  params: Promise<{ action: string }>;
};

export async function OPTIONS(req: NextRequest, context: RouteContext) {
  const { action } = await context.params;
  switch (action) {
    case 'bootstrap':
      return bootstrapHandler.OPTIONS(req);
    case 'mutate':
      return mutateHandler.OPTIONS(req);
    case 'migrate':
      return migrateHandler.OPTIONS(req);
    default:
      return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
  }
}

export async function GET(req: NextRequest, context: RouteContext) {
  const { action } = await context.params;
  const cors = buildCorsHeaders(req.headers.get('origin'));
  switch (action) {
    case 'bootstrap':
      return bootstrapHandler.GET(req);
    case 'mutate':
      return NextResponse.json({ success: false, error: 'Method not allowed.' }, { status: 405, headers: cors });
    case 'migrate':
      return NextResponse.json({ success: false, error: 'Method not allowed.' }, { status: 405, headers: cors });
    default:
      return NextResponse.json({ success: false, error: 'Unknown workspace action.' }, { status: 404, headers: cors });
  }
}

export async function POST(req: NextRequest, context: RouteContext) {
  const { action } = await context.params;
  const cors = buildCorsHeaders(req.headers.get('origin'));
  switch (action) {
    case 'mutate':
      return mutateHandler.POST(req);
    case 'migrate':
      return migrateHandler.POST(req);
    case 'bootstrap':
      return NextResponse.json({ success: false, error: 'Method not allowed.' }, { status: 405, headers: cors });
    default:
      return NextResponse.json({ success: false, error: 'Unknown workspace action.' }, { status: 404, headers: cors });
  }
}
