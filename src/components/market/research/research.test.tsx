import { existsSync } from "node:fs";
import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteContext } from "@/components/site-navigation";
import { resolveLoginDestination } from "@/lib/auth-navigation";
import { researchHome, researchPaths, researchSlugs, studyHref } from "@/lib/research-paths";
import { siteHref } from "@/lib/site-path";
import { studyPage } from "./article";
import {
  baseline, ending, entry, nextClose, paths, races, refillComparison, sample, summerPath, variants,
  withdrawalPlans, withdrawalRates, withdrawalSample,
} from "./evidence";
import ResearchLibrary from "./library";
import { studies } from "./studies";

describe.each(["pc", "mobile"] as const)("%s strategy research", site => {
  const href = (path: string) => site === "mobile" ? "/m" + path : path;
  it("lists each published study with its own route and highlights the active tab", () => {
    const $ = load(renderToStaticMarkup(<SiteContext value={site}><ResearchLibrary mobile={site === "mobile"} /></SiteContext>));
    expect($("nav a[aria-current=page]").attr("href")).toBe(href(researchHome));
    expect($("nav a")).toHaveLength(3);
    expect($("section a").map((_, el) => $(el).attr("href")).get()).toEqual(researchSlugs.map(slug => href(studyHref(slug))));
    expect($("section h2").map((_, el) => $(el).text()).get()).toEqual(researchSlugs.map(slug => studies[slug].title));
    const withdrawalPreview = $('section a[href$="/withdrawals"]').text();
    expect(withdrawalPreview).toContain("15.94%");
    expect(withdrawalPreview).toContain("84.06%");
    expect($("details summary").text()).toContain("待验证");
  });

  it.each(researchSlugs)("shows the question, conclusion, sources and working links for %s", slug => {
    const { Page, metadata } = studyPage(slug);
    const $ = load(renderToStaticMarkup(<SiteContext value={site}><Page /></SiteContext>));
    const study = studies[slug];
    expect($("h1").text()).toBe(study.title);
    expect(metadata.description).toBe(study.conclusion);
    expect($("header strong").text()).toBe(study.conclusion);
    expect($("blockquote").text()).toBe(study.question);
    expect($("article > a").attr("href")).toBe(href(researchHome));
    expect($("aside a").map((_, el) => $(el).attr("href")).get())
      .toEqual(researchSlugs.filter(other => other !== slug).map(other => href(studyHref(other))));
    expect($('a[href="https://historyofmarket.com/api/ndx/daily.json"]')).toHaveLength(1);
    expect($("details ol li").length).toBeGreaterThan(2);
    if (slug === "entry-timing") {
      expect($("[download]")).toHaveLength(0);
      expect($("article").text()).toContain("269 / 348");
    } else {
      const file = $("[download]").attr("href")!;
      expect(file).toBe(slug === "withdrawals" ? "/research/ndx-withdrawals-2026-12-18.xlsx" : "/research/ndx-highs-2026-12-18.xlsx");
      expect(siteHref(site, file)).toBe(file);
      expect(existsSync("public" + file)).toBe(true);
    }
  });

  it("defaults to 3% and separates rolling outcomes, the peak start and the single 30-year sample", () => {
    const { Page } = studyPage("withdrawals");
    const $ = load(renderToStaticMarkup(<SiteContext value={site}><Page /></SiteContext>));
    const rates = $('[role="group"][aria-label="选择初始年提取率"] button');
    expect(rates.map((_, el) => $(el).text()).get()).toEqual(["2%", "3%", "4%", "5%"]);
    expect(rates.filter('[aria-pressed="true"]').text()).toBe("3%");
    const column = (table: number, index: number) => $("table").eq(table).find("tbody tr")
      .map((_, el) => $(el).find("td").eq(index).text()).get();
    expect(column(0, 0)).toEqual(["7", "7", "7", "4", "4"]);
    expect(column(1, 0)).toEqual(["137", "139", "140", "154", "153"]);
    expect(column(2, 0)).toEqual(["2,330.21", "2,285.90", "2,259.95", "2,200.43", "2,286.14"]);
    expect($("article").text()).toContain("少了 9.70 万");
    expect($("article").text()).toContain("199.77 万");
    expect($("[download]").text()).toContain("生活费提取");
  });
});

it("accepts published URLs only when returning from login", () => {
  for (const href of researchPaths) {
    expect(resolveLoginDestination(href + "?next=//example.com")).toEqual({ href, label: "纳指策略实验室" });
    expect(siteHref("mobile", href)).toBe("/m" + href);
  }
  for (const href of [researchHome + "/draft", researchHome + "/constructor", researchHome + "/new-highs/extra"]) {
    expect(resolveLoginDestination(href).href).toBe("/");
    expect(siteHref("mobile", href)).toBe(href);
  }
});

it("distinguishes completed paths from downside hits that precede a still-unreached target", () => {
  expect(nextClose.higher + nextClose.flat + nextClose.lower).toBe(sample.highs);
  expect(paths[0].complete).toBe(530);
  expect(paths[1].complete - paths[1].neverBelow).toBe(451);
  const unfinished = sample.highs - paths[1].complete;
  for (const r of races) expect(r.upFirst + r.downFirst).toBe(sample.highs);
  expect(races[1].downFirst).toBe(paths[1].downFive + unfinished);
  expect(races[2].downFirst).toBe(paths[1].downTen + unfinished);
  expect(summerPath[1] / summerPath[0]).toBeLessThan(0.95);
  expect(Math.min(...summerPath) / summerPath[0]).toBeGreaterThan(0.90);
  expect(Math.max(...summerPath.slice(0, -1))).toBeLessThan(summerPath[0] * 1.1);
  expect(summerPath.at(-1)!).toBeGreaterThanOrEqual(summerPath[0] * 1.1);
});

it("reconciles the terminal balance against both closed trades and uninvested cash", () => {
  expect(baseline.annual).toHaveLength(31);
  expect(ending(baseline)).toBeCloseTo(7309.59, 2);
  for (const variant of variants) {
    expect(variant.annual).toHaveLength(baseline.annual.length);
    expect(variant.cheaper + variant.dearer + variant.open).toBe(variant.id === "D" ? 34 : 65);
    expect(Math.abs(ending(variant) - ending(baseline) - variant.openEffect - variant.closedEffect)).toBeLessThan(0.01);
    expect(variant.cash > 0).toBe(variant.open > 0);
  }
});

it("keeps both entry samples separate and includes a losing example for lump sums", () => {
  expect(entry.month.count).toBe(348);
  expect(entry.high.count).toBe(sample.highs - 23);
  for (const group of Object.values(entry)) {
    expect(group.plans.map(p => p.months)).toEqual([3, 6, 12]);
    expect(group.plans.every(plan => plan.wins >= group.bestOfFour && plan.wins < group.count)).toBe(true);
    expect(group.examples.some(e => e.once < e.split)).toBe(true);
    expect(group.examples.some(e => e.once > e.split)).toBe(true);
  }
});

it("reconciles the withdrawal comparison with its distinct sets of starting dates", () => {
  expect(withdrawalSample.highs).toBe(sample.highs - 23);
  expect(withdrawalSample.advanceFewer + withdrawalSample.monthlyFewer).toBe(withdrawalSample.highs);
  expect(withdrawalRates.map(rate => withdrawalPlans.map(plan => plan.results[rate].failed))).toEqual([
    [0, 0, 0, 0, 0], [7, 7, 7, 4, 4], [13, 13, 12, 12, 12], [21, 22, 22, 21, 22],
  ]);
  for (const rate of withdrawalRates) {
    const pair = refillComparison[rate];
    expect(pair.more + pair.less + pair.same).toBe(withdrawalSample.windows);
    for (const { results } of withdrawalPlans) {
      expect(results[rate].peakMonths === 240).toBe(results[rate].firstMiss === null);
    }
  }
  expect(refillComparison[3]).toEqual({ more: 16, less: 101, same: 4, median: -9.7 });
});
