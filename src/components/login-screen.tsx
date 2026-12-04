'use client';

import { useEffect, useRef, useState } from 'react';

/** 服务端门禁：未登录时整站只渲染这个登录页，不接受关闭或跳过 */
export function LoginScreen({ setupRequired }: { setupRequired: boolean }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!setupRequired) inputRef.current?.focus();
  }, [setupRequired]);

  const submit = async () => {
    if (!password.trim() || loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        window.location.reload();
        return;
      }
      let message = '密码错误';
      try {
        const data = (await res.json()) as { error?: string };
        if (data?.error) message = data.error;
      } catch {
        /* 非 JSON 响应沿用默认文案 */
      }
      setError(message);
      setPassword('');
      inputRef.current?.focus();
    } catch {
      setError('网络请求失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-4">
      <h1 className="text-3xl sm:text-4xl font-bold brand-gradient mb-2">LibreTV Next</h1>
      {setupRequired ? (
        <section className="card w-full max-w-sm p-6">
          <h2 className="text-base font-semibold text-content mb-2">需要配置密码</h2>
          <p className="text-sm text-muted leading-relaxed">
            管理员尚未设置访问密码，站点已禁止访问。请在部署配置中设置
            <code className="text-accent"> PASSWORD </code>
            环境变量后重启服务。
          </p>
        </section>
      ) : (
        <section className="card w-full max-w-sm p-6">
          <h2 className="text-base font-semibold text-content mb-1">访问验证</h2>
          <p className="text-sm text-muted mb-4">请输入访问密码</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <label className="sr-only" htmlFor="site-password">
              访问密码
            </label>
            <input
              id="site-password"
              ref={inputRef}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input w-full"
              placeholder="密码"
              autoComplete="current-password"
              maxLength={200}
            />
            {error && (
              <p className="mt-2 text-sm text-danger" role="alert">
                {error}
              </p>
            )}
            <button
              type="submit"
              className="btn-primary w-full mt-4"
              disabled={loading || !password.trim()}
            >
              {loading ? '验证中...' : '进入'}
            </button>
          </form>
        </section>
      )}
    </main>
  );
}