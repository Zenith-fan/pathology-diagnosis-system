/** PATHO VISION 品牌标记：六边形切片 + 细胞核/扫描环 */
export default function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path d="M24 3 43 14v20L24 45 5 34V14L24 3Z" fill="#1f6b4d" />
      <path d="M24 9 37 16.5v13L24 37 11 29.5v-13L24 9Z" stroke="#bfe0c6" strokeWidth="1.3" />
      <circle cx="24" cy="23" r="5.1" fill="#b7d36b" />
      <circle cx="24" cy="23" r="9.4" stroke="#8fc7a4" strokeWidth="1.1" strokeDasharray="2 3" />
      <circle cx="33.2" cy="15.4" r="1.6" fill="#dcefe1" />
    </svg>
  );
}
