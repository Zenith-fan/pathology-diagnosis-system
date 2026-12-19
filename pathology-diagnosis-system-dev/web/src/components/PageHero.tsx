import type { ReactNode } from 'react';

interface Props {
  eyebrow: string;
  title: ReactNode;
  desc?: ReactNode;
  extra?: ReactNode;
}

/** 内页统一头部：英文小标签 + 大标题 + 说明 + 右侧操作区 */
export default function PageHero({ eyebrow, title, desc, extra }: Props) {
  return (
    <div className="page-hero">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1 className="section-title">{title}</h1>
        {desc && <p className="section-sub">{desc}</p>}
      </div>
      {extra && <div className="page-hero-extra">{extra}</div>}
    </div>
  );
}
