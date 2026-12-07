import ErrorScreen from "@/components/ErrorScreen";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "403 - Forbidden | Teens Software Solutions",
};

export default function ForbiddenPage() {
  return <ErrorScreen statusCode={403} fullScreen />;
}
