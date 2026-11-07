import { candidatesForChannel, defaultDcaAccount, isLegalDcaAccount, type DcaAccount, type DcaChannelKind, type DcaPlanView, type DcaShareCandidate } from "./dca";

export function resolveDcaFormDefaults({
  candidates,
  plan,
  defaultChannelKind,
  defaultAccount,
  defaultSymbol,
  draftChannelKind,
  draftAccount,
}: {
  candidates: DcaShareCandidate[];
  plan?: Pick<DcaPlanView, "channelKind" | "symbol" | "shareClass" | "account">;
  defaultChannelKind?: DcaChannelKind;
  defaultAccount?: string | null;
  defaultSymbol?: string | null;
  draftChannelKind?: unknown;
  draftAccount?: string | null;
}) {
  const channelKind = plan?.channelKind ?? defaultChannelKind ?? (draftChannelKind === "direct" || draftChannelKind === "agency" ? draftChannelKind : "agency");
  const candidate = defaultSymbol ? candidatesForChannel(candidates, channelKind).find((row) => row.symbol === defaultSymbol) : undefined;
  const share = plan ? `${plan.symbol}:${plan.shareClass}` : candidate?.key ?? "";
  const preferredAccount = plan ? plan.account : [defaultAccount, draftAccount].find((value): value is string => Boolean(value && isLegalDcaAccount(channelKind, value)));
  const account = preferredAccount && isLegalDcaAccount(channelKind, preferredAccount) ? preferredAccount as DcaAccount : defaultDcaAccount(channelKind);
  return { channelKind, account, share };
}
