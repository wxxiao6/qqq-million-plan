export function FundMark({ name, index }: { name: string; index: number }) {
  return <span aria-hidden className="op-mark" data-color={index % 6}>{name.slice(0,1)}</span>;
}
