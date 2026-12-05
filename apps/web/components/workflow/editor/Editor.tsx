'use client';

import {
    addEdge,
    applyEdgeChanges,
    applyNodeChanges,
    Background,
    BackgroundVariant,
    Panel,
    ReactFlow,
    useEdgesState,
    useNodesState,
    useOnSelectionChange,
    useReactFlow,
} from 'reactflow';
import type { Connection, Edge, EdgeChange, Node, NodeChange } from 'reactflow';
import type { WorkflowEdge } from '@neuron/shared';
import { debounce } from 'lodash';
import { useCallback, useEffect, useMemo } from 'react';
import { useStore } from 'zustand';
import 'reactflow/dist/style.css';
import { nodeCatalog } from '@neuron/nodes/client';
import { graphStore, runtimeStore, sessionStore, uiStore } from '@/stores/workflow';
import { deriveReactFlowView } from '@/stores/workflow/selectors';
import { insertTemplateNode } from '@/stores/workflow/commands/graphCommands';
import { EmptyGraphMenu } from '@/components/workflow/editor/EmptyGraphContextMenu';
import DynamicNode from '@/components/workflow/editor/nodes/DynamicNode';
import { EditorLoader } from '@/components/workflow/editor/EditorLoader';
import TriggerNode from '@/components/workflow/editor/nodes/TriggerNode';
import { DndProvider, DroppableZone } from '@neuron/ui';
import { EditorLayout } from '@/components/workflow/editor/layout/EditorLayout';
import { EditorTopMenu } from './menu/EditorTopMenu';
import { EditorBottomMenu } from './menu/EditorBottomMenu';
import { DeploymentPanel } from '@/components/workflow/editor/Panel/deployment/DeploymentPanel';
import { WorkflowSettingsDialog } from '@/components/workflow/WorkflowSettingsDialog';
import { useWorkflows } from '@/hooks/workflow/useWorkflows';
import { WorkflowActionType } from '@/constants';
import { Blocks, Layers, ShieldCheck, XCircle } from 'lucide-react';
import { EditorNetworkGate } from '@/components/workflow/editor/EditorNetworkGate';
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuLabel,
    ContextMenuSeparator,
    ContextMenuShortcut,
    ContextMenuTrigger,
} from '@/components/ui/context-menu';

const snapGrid: [number, number] = [80, 80];


function EditorWorkflowSettingsDialog() {
    const workflowMetadata = useStore(graphStore, (state) => state.workflow);
    const graph = useStore(graphStore, (state) => state.graph);
    const globalVariables = useStore(graphStore, (state) => state.globalVariables);
    const setWorkflowMetadata = useStore(graphStore, (state) => state.setWorkflowMetadata);
    const setWorkflowSettingsDialogOpen = useStore(uiStore, (state) => state.setWorkflowSettingsDialogOpen);
    const { workflowsDispatcher } = useWorkflows();

    return (
        <WorkflowSettingsDialog
            key={workflowMetadata.id}
            workflow={{
                ...workflowMetadata,
                status: workflowMetadata.status === 'active' || workflowMetadata.status === 'archived'
                    ? workflowMetadata.status
                    : 'draft',
            }}
            snapshot={{ graph, globalVariables }}
            open
            onOpenChange={setWorkflowSettingsDialogOpen}
            onSaved={(updated) => {
                const next: {
                    name: string;
                    description: string;
                    status: 'draft' | 'active' | 'archived';
                    isActive: boolean;
                } = {
                    name: updated.name,
                    description: updated.description ?? '',
                    status: updated.status === 'active' || updated.status === 'archived'
                    ? updated.status
                    : 'draft' as const,
                    isActive: updated.isActive ?? workflowMetadata.status === 'active',
                };
                setWorkflowMetadata({ ...workflowMetadata, ...next });
                workflowsDispatcher({
                    type: WorkflowActionType.UPDATE_WORKFLOW,
                    id: updated.id,
                    payload: next,
                });
            }}
        />
    );
}

export function Editor() {
    const graph = useStore(graphStore, (state) => state.graph);
    const selectedNodeId = useStore(uiStore, (state) => state.selectedNodeId);
    const activeEdges = useStore(runtimeStore, (state) => state.activeEdges);
    const nodeStatus = useStore(runtimeStore, (state) => state.nodeStatus);
    const isRunning = useStore(sessionStore, (state) => state.isRunning);
    const resetFlowVisuals = useStore(runtimeStore, (state) => state.resetFlowVisuals);
    const isWorkflowLoading = useStore(sessionStore, (state) => state.isWorkflowLoading);
    const isDeployWorkflowDialogOpen = useStore(uiStore, (state) => state.isDeployWorkflowDialogOpen);
    const workflowName = useStore(graphStore, (state) => state.workflow.name);
    const { project } = useReactFlow();
    const isWorkflowSettingsDialogOpen = useStore(uiStore, (state) => state.isWorkflowSettingsDialogOpen);

    const updateNodePosition = useStore(graphStore, (state) => state.updateNodePosition);
    const addGraphEdge = useStore(graphStore, (state) => state.addEdge);
    const deleteGraphNode = useStore(graphStore, (state) => state.deleteNode);
    const deleteGraphEdge = useStore(graphStore, (state) => state.deleteEdge);
    const selectNode = useStore(uiStore, (state) => state.selectNode);
    const setActivePanel = useStore(uiStore, (state) => state.setActivePanel);
    const setDeployDialogOpen = useStore(uiStore, (state) => state.setDeployDialogOpen);
    const addGraphNode = useStore(graphStore, (state) => state.addNode);

    const view = useMemo(
        () => deriveReactFlowView(graph, selectedNodeId, activeEdges, nodeStatus),
        [graph, selectedNodeId, activeEdges, nodeStatus]
    );
    const rfNodes = view.nodes as Node[];
    const rfEdges = view.edges as Edge[];

    const [graphNodes, setGraphNodes] = useNodesState([]);
    const [graphEdges, setGraphEdges] = useEdgesState([]);

    const nodeTypes = useMemo(() => {
        if (!nodeCatalog) return {};
        return Object.fromEntries(
            nodeCatalog.map((node) => [
                node.type,
                node.type.startsWith('Trigger.') ? TriggerNode : DynamicNode,
            ])
        );
    }, []);

    const handleSelectionChange = useCallback(
        ({ nodes: selectedNodes }: { nodes: Node[] }) => {
            selectNode(selectedNodes[0]?.id ?? null);
        },
        [selectNode]
    );

    useOnSelectionChange({ onChange: handleSelectionChange });

    useEffect(() => {
        setGraphNodes(rfNodes);
        setGraphEdges(rfEdges);
    }, [rfNodes, rfEdges, setGraphNodes, setGraphEdges]);

    const debouncedUpdatePosition = useMemo(
        () => debounce((id: string, position: { x: number; y: number }) => {
            updateNodePosition(id, position);
        }, 100),
        [updateNodePosition]
    );

    const debouncedAddEdge = useMemo(
        () => debounce((edge: WorkflowEdge) => {
            addGraphEdge(edge);
        }, 200),
        [addGraphEdge]
    );

    useEffect(
        () => () => {
            debouncedUpdatePosition.cancel();
            debouncedAddEdge.cancel();
        },
        [debouncedUpdatePosition, debouncedAddEdge]
    );

    const onNodeDragStop = useCallback(
        (_event: unknown, node: Node) => {
            debouncedUpdatePosition(node.id, node.position);
        },
        [debouncedUpdatePosition]
    );

    const onConnect = useCallback(
        (connection: Connection) => {
            if (!connection.source || !connection.target) return;
            const newEdge: WorkflowEdge = {
                id: crypto.randomUUID(),
                source: connection.source,
                target: connection.target,
                sourceHandle: connection.sourceHandle ?? undefined,
                targetHandle: connection.targetHandle ?? undefined,
            };
            setGraphEdges((edges) => addEdge(newEdge as Edge, edges));
            debouncedAddEdge(newEdge);
        },
        [setGraphEdges, debouncedAddEdge]
    );

    const handleNodesChange = useCallback(
        (changes: NodeChange[]) => {
            setGraphNodes((nodes) => applyNodeChanges(changes, nodes));
            changes.forEach((change) => {
                if (change.type === 'remove') deleteGraphNode(change.id);
            });
        },
        [deleteGraphNode, setGraphNodes]
    );

    const handleEdgesChange = useCallback(
        (changes: EdgeChange[]) => {
            setGraphEdges((edges) => applyEdgeChanges(changes, edges));
            changes.forEach((change) => {
                if (change.type === 'remove') deleteGraphEdge(change.id);
            });
        },
        [deleteGraphEdge, setGraphEdges]
    );

    const handleCanvasClear = useCallback(() => {
        if (!isRunning) resetFlowVisuals();
    }, [isRunning, resetFlowVisuals]);

    const handleNodeClick = useCallback(
        (_event: unknown, node: Node) => {
            selectNode(node.id);
        },
        [selectNode]
    );

    const handleNodeDoubleClick = useCallback(
        (_event: unknown, node: Node) => {
            selectNode(node.id);
            setActivePanel('node-config', 'right');
        },
        [selectNode, setActivePanel]
    );

    const handleAddNode = useCallback(
        () => setActivePanel('node-library', 'left'),
        [setActivePanel]
    );

    const handleDnd = useCallback(
        (
            templateId: string,
            targetId: string | null,
            dragData: Record<string, unknown> | undefined,
            dropPoint?: { x: number; y: number },
        ) => {
            // The canvas is the only drop target. Inspector panels and menus
            // must never accept a workflow component drop.
            if (targetId !== 'editor-canvas' || !dropPoint || !dragData?.template) return;

            const templateNode = nodeCatalog?.find(
                (candidate) => candidate.template.key === templateId
            );
            const canvas = document.querySelector<HTMLElement>('[data-editor-canvas-surface]');
            if (!templateNode || !canvas) return;

            const bounds = canvas.getBoundingClientRect();
            const flowPosition = project({
                x: dropPoint.x - bounds.left,
                y: dropPoint.y - bounds.top,
            });
            const inserted = insertTemplateNode(
                { addNode: addGraphNode, addEdge: addGraphEdge },
                templateNode,
                undefined,
                () => crypto.randomUUID(),
                null,
                flowPosition,
            );
            if (inserted) selectNode(null);
        },
        [addGraphNode, addGraphEdge, project, selectNode]
    );

    return (
        <EditorNetworkGate>
        <>
            {isWorkflowLoading ? (
                <EditorLoader />
            ) : (
                <DndProvider
                    onMove={handleDnd}
                    renderOverlay={(id, data) => {
                        const template = data?.template as { label?: string; description?: string; category?: string } | undefined;
                        return (
                            <div className="pointer-events-none flex w-64 items-center gap-3 rounded-xl border border-foreground/25 bg-card/95 p-3 text-foreground shadow-2xl backdrop-blur-xl">
                                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted">
                                    <Blocks className="size-4 text-foreground" />
                                </span>
                                <span className="min-w-0">
                                    <span className="block truncate text-xs font-semibold">{template?.label || id}</span>
                                    <span className="block truncate text-[10px] text-muted-foreground">{template?.category || 'Workflow component'} · Drop on canvas</span>
                                </span>
                            </div>
                        );
                    }}
                >
                    <div className="screen">
                        <EditorLayout>
                        <ContextMenu modal={false}>
                            <ContextMenuTrigger
                                asChild
                                onContextMenu={(event) => {
                                    const target = event.target as HTMLElement;
                                    if (!target.closest('.react-flow__pane')) {
                                        event.preventDefault();
                                        event.stopPropagation();
                                    }
                                }}
                            >
                                <div data-editor-canvas-context className="h-full w-full">
                                    <DroppableZone id="editor-canvas" className="h-full w-full">
                                    <div data-editor-canvas-surface className="h-full w-full">
                                    <ReactFlow
                                className="container-full"
                                nodes={graphNodes}
                                edges={graphEdges}
                                nodeTypes={nodeTypes}
                                onNodesChange={handleNodesChange}
                                onEdgesChange={handleEdgesChange}
                                onNodeDragStop={onNodeDragStop}
                                onConnect={onConnect}
                                onNodeClick={handleNodeClick}
                                onNodeDoubleClick={handleNodeDoubleClick}
                                onPaneClick={handleCanvasClear}
                                onPaneDoubleClick={handleCanvasClear}
                                fitView
                                snapToGrid
                                snapGrid={snapGrid}
                                minZoom={0.12}
                                maxZoom={5}
                            >
                                <Background
                                    color="var(--border)"
                                    gap={80}
                                    variant={BackgroundVariant.Cross}
                                    size={18}
                                />
                                <EditorTopMenu />
                                <EditorBottomMenu />
                                {graphNodes.length === 0 && (
                                    <Panel position="top-center" className="container-fit canter top-[40%]!">
                                        <EmptyGraphMenu onAddNode={handleAddNode} />
                                    </Panel>
                                )}
                                <DeploymentPanel
                                    isOpen={isDeployWorkflowDialogOpen}
                                    onOpenChange={setDeployDialogOpen}
                                    workflowName={workflowName}
                                />
                                    </ReactFlow>
                                    </div>
                                    </DroppableZone>
                                </div>
                            </ContextMenuTrigger>
                            <ContextMenuContent className="w-56 rounded-xl border-border bg-popover/95 shadow-2xl backdrop-blur-xl">
                                <ContextMenuLabel className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                                    Canvas
                                </ContextMenuLabel>
                                <ContextMenuItem onSelect={handleAddNode} className="rounded-lg text-xs">
                                    <Blocks className="mr-2 size-4" />
                                    Add component
                                    <ContextMenuShortcut>Shift + A</ContextMenuShortcut>
                                </ContextMenuItem>
                                <ContextMenuSeparator />
                                <ContextMenuItem
                                    onSelect={() => uiStore.getState().openPanel('graph-navigator')}
                                    className="rounded-lg text-xs"
                                >
                                    <Layers className="mr-2 size-4" />
                                    Graph navigator
                                </ContextMenuItem>
                                <ContextMenuItem
                                    onSelect={() => uiStore.getState().openPanel('workflow-inspector')}
                                    className="rounded-lg text-xs"
                                >
                                    <ShieldCheck className="mr-2 size-4" />
                                    Workflow checks
                                </ContextMenuItem>
                                <ContextMenuItem
                                    onSelect={() => selectNode(null)}
                                    disabled={!selectedNodeId}
                                    className="rounded-lg text-xs"
                                >
                                    <XCircle className="mr-2 size-4" />
                                    Clear selection
                                </ContextMenuItem>
                            </ContextMenuContent>
                        </ContextMenu>
                    </EditorLayout>
                    </div>
                </DndProvider>
            )}
            {isWorkflowSettingsDialogOpen ? <EditorWorkflowSettingsDialog /> : null}
        </>
        </EditorNetworkGate>
    );
}
