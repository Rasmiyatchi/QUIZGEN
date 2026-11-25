/**
 * M0 — zod asosidagi so'rov validatsiyasi (body / query / params).
 * Noto'g'ri so'rov 400 + aniq xabar bilan rad etiladi; handler faqat tozalangan ma'lumotni ko'radi.
 */
import type { Request, Response, NextFunction } from 'express';
import type { ZodType } from 'zod';

function fail(res: Response, issues: { path: PropertyKey[]; message: string }[]) {
  res.status(400).json({
    error: "So'rov ma'lumotlari noto'g'ri.",
    code: 'VALIDATION',
    details: issues.map((i) => ({ field: i.path.map(String).join('.'), message: i.message })),
  });
}

export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const r = schema.safeParse(req.body ?? {});
    if (!r.success) return fail(res, r.error.issues);
    req.body = r.data;
    next();
  };
}

export function validateQuery<T>(schema: ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const r = schema.safeParse(req.query ?? {});
    if (!r.success) return fail(res, r.error.issues);
    (req as any).validatedQuery = r.data;
    next();
  };
}

export function validateParams<T>(schema: ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const r = schema.safeParse(req.params ?? {});
    if (!r.success) return fail(res, r.error.issues);
    next();
  };
}
