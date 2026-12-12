import "server-only";
import { getConfig } from "./config";

// The browser and the Next.js server may reach the API over different networks.
export function getServerApiUrl(): string {
  return process.env.INTERNAL_API_URL || getConfig().apiUrl;
}
