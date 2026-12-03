'use client';

import type { EdgeProps } from 'reactflow';
import { useStore } from 'zustand';
import { runtimeStore } from '@/stores/workflow/runtimeStore';

export default function WorkflowEdge(props: EdgeProps) {
  const { id } = props;

  const isActive = useStore(runtimeStore, (state) => state.activeEdges[id]);

  return (
    <div
      {...props}
      style={{
        stroke: isActive ? '#a3a3a3' : '#989898',
        strokeWidth: isActive ? 2 : 1,
        strokeDasharray: isActive ? '6 4' : 'none',
        animation: isActive ? 'dash 1s linear infinite' : 'none',
      }}
    />
  );
}
