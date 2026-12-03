"use client";

import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { englishMessages } from "./messages";

export function GameMessages({ children }: { children: ReactNode }) {
  return <NextIntlClientProvider {...englishMessages}>{children}</NextIntlClientProvider>;
}
