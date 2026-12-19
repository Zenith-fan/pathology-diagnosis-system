import type { NextFunction, Request, Response } from 'express';

/** 携带 HTTP 状态码的业务错误；统一由 errorHandler 转成 { message } JSON */
export class AppError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function apiNotFound(req: Request, res: Response): void {
  res.status(404).json({ message: `接口不存在: ${req.method} ${req.path}` });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.status).json({ message: err.message });
    return;
  }
  // Zod 校验错误 → 400，取第一条提示
  if (err && typeof err === 'object' && 'issues' in err && Array.isArray((err as { issues: unknown[] }).issues)) {
    const issues = (err as { issues: Array<{ message: string }> }).issues;
    res.status(400).json({ message: issues[0]?.message ?? '参数错误' });
    return;
  }
  // JSON 请求体解析错误 → 400
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ message: '请求体格式错误' });
    return;
  }
  console.error(err);
  res.status(500).json({ message: '服务器内部错误' });
}
