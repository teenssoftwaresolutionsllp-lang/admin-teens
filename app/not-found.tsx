import ErrorScreen from "@/components/ErrorScreen";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "404 - Page Not Found | Teens Software Solutions",
};

export default function NotFound() {
  return <ErrorScreen statusCode={404} fullScreen />;
}
