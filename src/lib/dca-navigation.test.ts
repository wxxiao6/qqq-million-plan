import { expect, it } from "vitest";
import { readDcaFilters } from "./dca-navigation";

it("opens the DCA page on active plans by default", () => {
  expect(readDcaFilters({}).status).toBe("active");
  expect(readDcaFilters({ planStatus: "active" }).status).toBe("active");
  expect(readDcaFilters({ planStatus: "paused" }).status).toBe("paused");
  expect(readDcaFilters({ planStatus: "ended" }).status).toBe("ended");
});
