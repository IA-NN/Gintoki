import { OfficeApp } from "@/components/OfficeApp";

export default async function OfficePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  return <OfficeApp workspaceId={workspaceId} />;
}
