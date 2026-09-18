import { readMeal } from "../_shared/read-meal.ts";
import { ReadMealRequest } from "../_shared/schema.ts";
import { serveAi } from "../_shared/serve.ts";

/**
 * POST /functions/v1/read-meal — what the phone asks instead of the website's
 * logFoodAction / logFoodPhotoAction. The Gemini keys stay here; the phone
 * only ever sees the reading.
 */
serveAi("read-meal", ReadMealRequest, (body, user, store, settings) => readMeal(body, user, store, settings));
