import { NextResponse } from 'next/server';
import { createCategorySchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { readSession } from '../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../lib/server/problem-response';

/** BFF: create a course category. The API enforces `course.category.create`. */
export async function POST(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  let dto;
  try {
    dto = createCategorySchema.parse(await req.json());
  } catch (err) {
    return zodProblem(err, 'Please check the category details.');
  }

  try {
    const category = await apiClient.createCategory(session.accessToken, dto);
    return NextResponse.json(category, { status: 201 });
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not create the category' }, { status: 502 });
  }
}
