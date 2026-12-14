import {WorkspaceDetailView} from "@/components/workflow/workspace/WorkspaceDetailView";

export default async function Page({ params }: { params: Promise<{ workspaceId: string }> }) {
    const { workspaceId } = await params

    return (
        <div className="flex min-h-full flex-1 flex-col gap-6 p-0">
            <WorkspaceDetailView workspaceId={workspaceId} />
        </div>
    )
}