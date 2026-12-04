import { ActionIcon, Button, Group, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { BLOCKS, DEFAULT_LAYOUT, moveBlock, toggleBlock, type Layout } from "../layout";
import { IconDown, IconEye, IconEyeOff, IconGrip, IconUp } from "./icons";

interface Props {
  layout: Layout;
  onChange: (layout: Layout) => void;
}

/** Show/hide and reorder the blocks of the main area (drag a row, or use the arrows). */
export function LayoutPanel({ layout, onChange }: Props) {
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  return (
    <Stack gap={4}>
      {layout.map((b, i) => (
        <Group
          key={b.id}
          gap={4}
          wrap="nowrap"
          draggable
          className={["layout-row", !b.visible && "off", drag === i && "dragging", over === i && drag !== i && "over"].filter(Boolean).join(" ")}
          onDragStart={(e) => {
            setDrag(i);
            e.dataTransfer.effectAllowed = "move";
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(i);
          }}
          onDragLeave={() => setOver((o) => (o === i ? null : o))}
          onDrop={(e) => {
            e.preventDefault();
            if (drag != null) onChange(moveBlock(layout, drag, i));
            setDrag(null);
            setOver(null);
          }}
          onDragEnd={() => {
            setDrag(null);
            setOver(null);
          }}
        >
          <span className="grip">
            <IconGrip />
          </span>
          <Text size="sm" flex={1} c={b.visible ? undefined : "dimmed"} td={b.visible ? undefined : "line-through"} truncate>
            {BLOCKS[b.id]}
          </Text>
          <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Move ${BLOCKS[b.id]} up`} disabled={i === 0} onClick={() => onChange(moveBlock(layout, i, i - 1))}>
            <IconUp />
          </ActionIcon>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={`Move ${BLOCKS[b.id]} down`}
            disabled={i === layout.length - 1}
            onClick={() => onChange(moveBlock(layout, i, i + 1))}
          >
            <IconDown />
          </ActionIcon>
          <ActionIcon
            variant="subtle"
            color={b.visible ? "blue" : "gray"}
            size="sm"
            aria-label={`${b.visible ? "Hide" : "Show"} ${BLOCKS[b.id]}`}
            aria-pressed={b.visible}
            onClick={() => onChange(toggleBlock(layout, b.id))}
          >
            {b.visible ? <IconEye /> : <IconEyeOff />}
          </ActionIcon>
        </Group>
      ))}
      <Button size="compact-xs" variant="subtle" color="gray" onClick={() => onChange(DEFAULT_LAYOUT)} style={{ alignSelf: "flex-start" }}>
        Reset layout
      </Button>
    </Stack>
  );
}
