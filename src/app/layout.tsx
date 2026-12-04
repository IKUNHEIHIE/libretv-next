import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import './globals.css';
import { Providers } from '@/components/providers';
import { LoginScreen } from '@/components/login-screen';
import { SESSION_COOKIE, isPasswordConfigured, verifySession } from '@/lib/auth';

// 每个请求都要校验会话 cookie，页面不能在构建期静态生成
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: {
    default: 'LibreTV Next - 免费在线视频搜索与观看平台',
    template: '%s - LibreTV Next',
  },
  description:
    'LibreTV Next 是一个免费的在线视频搜索平台，无广告、安全，提供来自多个视频源的内容搜索与观看服务，无需注册即可使用。',
  manifest: '/manifest.webmanifest',
  // 图标沿用上游 artwork：同一张图导出的多尺寸 + 根目录 favicon.ico 兜底。
  // 只声明单张 512 时，抓取端只能拿大图缩放，小尺寸下易糊、看起来「没填满」。
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/icons/icon-96.png', sizes: '96x96', type: 'image/png' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  themeColor: '#0b101a',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // 服务端门禁：没有有效会话时整站只返回登录页，应用界面不会出现在 HTML 里
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  const passwordRequired = isPasswordConfigured();
  const authenticated = passwordRequired && verifySession(token);

  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        {/* 首屏前同步主题，避免亮暗闪烁 */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var t=localStorage.getItem('libretv-theme')||'dark';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})()",
          }}
        />
      </head>
      <body>
        {authenticated ? <Providers>{children}</Providers> : <LoginScreen setupRequired={!passwordRequired} />}
      </body>
    </html>
  );
}
