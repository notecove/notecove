/**
 * Mock for react-dnd
 */
import * as React from 'react';

export const DndProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  return React.createElement('div', { 'data-testid': 'dnd-provider' }, children);
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const useDrag = (): [{ isDragging: boolean }, (el: any) => void, (el: any) => void] => [
  { isDragging: false },
  () => {},
  () => {},
];
export const useDrop = (): [
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  { isOver: boolean; canDrop: boolean },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (el: any) => void,
] => [{ isOver: false, canDrop: false }, () => {}];
export const useDragLayer = () => ({
  item: null,
  itemType: null,
  currentOffset: null,
  isDragging: false,
});
