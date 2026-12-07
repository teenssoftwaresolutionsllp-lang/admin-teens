import LoadingScreen from "@/components/LoadingScreen";

export default function DashboardLoading() {
  return (
    <LoadingScreen
      label="Loading Dashboard..."
      sublabel="Fetching HR records and analytics"
    />
  );
}
