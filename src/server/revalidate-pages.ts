import { revalidatePath } from "next/cache";
import { siteHref } from "@/lib/site-path";

export function revalidatePages(path: string) {
  revalidatePath(path);
  revalidatePath(siteHref("mobile", path));
}
