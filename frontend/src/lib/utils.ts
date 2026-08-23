import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatScore(score: number) {
  return `${Math.round(score)}%`;
}

export function platformLabel(platform: string) {
  const map: Record<string, string> = {
    naukri: "Naukri",
    foundit: "Foundit",
    shine: "Shine",
    linkedin: "LinkedIn",
    indeed: "Indeed",
    wellfound: "Wellfound",
    instahyre: "Instahyre",
  };
  return map[platform.toLowerCase()] || platform;
}
