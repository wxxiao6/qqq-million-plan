// Only published studies should participate in mobile redirects and login return URLs.
export const researchHome = "/market/research";
export const researchSlugs = ["new-highs", "sell-and-rebuy", "entry-timing", "withdrawals"] as const;
export type ResearchSlug = (typeof researchSlugs)[number];

export function studyHref(slug: ResearchSlug) {
  return `${researchHome}/${slug}`;
}

export const researchPaths = [researchHome, ...researchSlugs.map(studyHref)];
