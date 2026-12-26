"use client";

import { useMemo } from "react";
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import type { ConversationMessage } from "@/lib/api";

interface MessageNodeData extends Record<string, unknown> {
  role: string;
  excerpt: string;
  depth: number;
  selected: boolean;
}

type MessageFlowNode = Node<MessageNodeData, "message">;

function MessageNodeView({ data }: NodeProps<MessageFlowNode>) {
  return (
    <div
      className={`w-52 rounded-xl border bg-[#161618] p-3 text-[#F4F4F5] shadow-sm ${
        data.selected ? "border-[#6366F1] ring-2 ring-[#6366F1]/30" : "border-[#27272A]"
      }`}
    >
      <Handle
        id="target"
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-2 !border-[#161618] !bg-[#71717A]"
      />
      <div className="mb-2 flex items-center justify-between gap-2">
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
            data.role === "assistant"
              ? "bg-[#222338] text-[#A5A8FF]"
              : "bg-amber-500/15 text-amber-300"
          }`}
        >
          {data.role}
        </span>
        <span className="text-[10px] text-[#9CA3AF]">depth {data.depth}</span>
      </div>
      <p className="text-xs leading-5 text-[#D4D4D8]">{data.excerpt}</p>
      <Handle
        id="source"
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-2 !border-[#161618] !bg-[#71717A]"
      />
    </div>
  );
}

const nodeTypes = { message: MessageNodeView };

interface DialogueGraphProps {
  messages: ConversationMessage[];
  selectedMessageId: string | null;
  onSelect: (messageId: string) => void;
}

export function DialogueGraph({
  messages,
  selectedMessageId,
  onSelect,
}: DialogueGraphProps) {
  const { nodes, edges } = useMemo(() => {
    const messageById = new Map(messages.map((message) => [message.id, message]));
    const messageIds = new Set(messageById.keys());
    const depthById = new Map<string, number>();
    const countsByDepth = new Map<number, number>();
    const buildDepth = (message: ConversationMessage): number => {
      const path: ConversationMessage[] = [];
      const pathIndex = new Map<string, number>();
      let current: ConversationMessage | undefined = message;
      let depth = 0;

      while (current) {
        const cached = depthById.get(current.id);
        if (cached !== undefined) {
          depth = cached;
          break;
        }

        const cycleStart = pathIndex.get(current.id);
        if (cycleStart !== undefined) {
          for (let index = cycleStart; index < path.length; index += 1) {
            depthById.set(path[index].id, 0);
          }
          path.length = cycleStart;
          break;
        }

        pathIndex.set(current.id, path.length);
        path.push(current);
        current = current.parent_id ? messageById.get(current.parent_id) : undefined;
      }

      for (let index = path.length - 1; index >= 0; index -= 1) {
        const item = path[index];
        depth =
          item.parent_id && messageById.has(item.parent_id)
            ? depth + 1
            : 0;
        depthById.set(item.id, depth);
      }

      return depthById.get(message.id) ?? 0;
    };

    const flowNodes: MessageFlowNode[] = messages.map((message) => {
      const depth = buildDepth(message);
      const row = countsByDepth.get(depth) ?? 0;
      countsByDepth.set(depth, row + 1);
      return {
        id: message.id,
        type: "message",
        position: { x: depth * 270 + 32, y: row * 145 + 32 },
        data: {
          role: message.role,
          excerpt:
            message.content.length > 78
              ? `${message.content.slice(0, 78)}…`
              : message.content,
          depth,
          selected: message.id === selectedMessageId,
        },
      };
    });
    const flowEdges: Edge[] = messages
      .filter(
        (message) => message.parent_id && messageIds.has(message.parent_id),
      )
      .map((message) => ({
        id: `${message.parent_id}-${message.id}`,
        source: message.parent_id as string,
        target: message.id,
        sourceHandle: "source",
        targetHandle: "target",
        type: "smoothstep",
        animated: false,
        style: { stroke: "#94a3b8", strokeWidth: 1.5 },
      }));
    return { nodes: flowNodes, edges: flowEdges };
  }, [messages, selectedMessageId]);

  if (!messages.length) {
    return (
      <div className="grid h-72 place-items-center rounded-2xl border border-dashed border-[#2C2C34] bg-[#1C1C21] text-sm text-[#9CA3AF]">
        Messages will appear here as your dialogue grows.
      </div>
    );
  }

  return (
    <div className="h-[420px] overflow-hidden rounded-2xl border border-[#27272A] bg-[#0E0E10]">
      <ReactFlow<MessageFlowNode, Edge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodeClick={(_, node) => onSelect(node.id)}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        nodesDraggable
        nodesConnectable={false}
        elementsSelectable
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#3F3F46" gap={22} />
        <MiniMap
          pannable
          zoomable
          nodeColor={(node) =>
            node.data.role === "assistant" ? "#6366F1" : "#A855F7"
          }
        />
        <Controls />
      </ReactFlow>
    </div>
  );
}
