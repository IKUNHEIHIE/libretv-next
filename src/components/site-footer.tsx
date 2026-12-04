'use client';

import { useAuth } from '@/components/auth';

/** 全站统一页脚：本仓库链接 + 版本号 + 上游署名 */
export function SiteFooter() {
  const { version } = useAuth();
  return (
    <footer className="border-t border-line py-4">
      <p className="text-center text-xs text-faint">
        <a
          href="https://github.com/IKUNHEIHIE/libretv-next"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-accent"
        >
          LibreTV Next{version ? ` v${version}` : ''}
        </a>
        {' · '}
        <a
          href="https://github.com/LibreSpark/LibreTV"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-accent"
        >
          基于 LibreTV
        </a>
        {' · '}
        AGPL-3.0 License
      </p>
    </footer>
  );
}