import { cache } from "react";
import { fundDatabase } from "@/server/funds/database";
import { listNamedPlatforms } from "./named";

export const loadNamedPlatforms = cache(async (userId: string) => listNamedPlatforms(await fundDatabase(), userId));
