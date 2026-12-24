import { NextResponse } from 'next/server';
import { updateCategorySchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../lib/server/problem-response';

/** BFF: update / delete a course category. API enforces `course.category.{update,delete}`. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const { id } = await params;

  let dto;
  try {
    dto = updateCategorySchema.parse(await req.json());
  } catch (err) {
    return zodProblem(err, 'Please check the category details.');
  }

  try {
    return NextResponse.json(await apiClient.updateCategory(session.accessToken, id, dto));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not update the category' }, { status: 502 });
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const { id } = await params;

  try {
    return NextResponse.json(await apiClient.deleteCategory(session.accessToken, id));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not delete the category' }, { status: 502 });
  }
}
