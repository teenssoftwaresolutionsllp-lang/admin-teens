import ErrorScreen from "@/components/ErrorScreen";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "401 - Unauthorized | Teens Software Solutions",
};

export default function UnauthorizedPage() {
  return <ErrorScreen statusCode={401} fullScreen />;
}
