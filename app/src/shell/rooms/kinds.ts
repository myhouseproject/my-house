// Room kinds of the New item gallery (owner request 2026-12-10): one card per kind of room – kitchen, bathroom,
// bedroom, living room, garage, office… A room starts on its own blank floor (no house needed): the card creates the
// room's own floor plan ("<Room> · walls") and the tool that fits the kind (kitchen planner, bathroom, furniture or
// room sheet), connected, in a folder named after the room. Sizes are the starting values of the shape library.

export type RoomKindId = 'kitchen' | 'bathroom' | 'toilet' | 'bedroom' | 'living' | 'dining' | 'kids' | 'office' | 'guest'
  | 'hall' | 'wardrobe' | 'laundry' | 'pantry' | 'utility' | 'garage';

export interface RoomKind {
  id: RoomKindId;
  /** The item that is "the room": what the card opens. */
  tool: 'myhouse.kitchen' | 'myhouse.bathroom' | 'myhouse.furnishing' | 'myhouse.room';
  /** Starting interior size in mm (width × length) and ceiling height. */
  size: [number, number];
  icon: string;
}

/** Cards in gallery order: the rooms people design most first. Names and one-liners are i18n keys room.k.<id> / room.d.<id>. */
export const ROOM_KINDS: RoomKind[] = [
  { id: 'kitchen', tool: 'myhouse.kitchen', size: [3600, 3000], icon: 'M4 10h16v10H4zM4 14h16M8 4v3M12 4v3M16 4v3' },
  { id: 'bathroom', tool: 'myhouse.bathroom', size: [2500, 2200], icon: 'M4 12h16v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM6 12V5a2 2 0 0 1 4 0' },
  { id: 'bedroom', tool: 'myhouse.furnishing', size: [4000, 3500], icon: 'M3 18v-6h18v6M3 12V7h7v5M5 18v2M19 18v2' },
  { id: 'living', tool: 'myhouse.furnishing', size: [5500, 4500], icon: 'M4 14h16v4H4zM6 14V9h12v5M6 18v2M18 18v2' },
  { id: 'dining', tool: 'myhouse.furnishing', size: [4000, 3500], icon: 'M5 10h14M7 10v9M17 10v9M9 6h6' },
  { id: 'kids', tool: 'myhouse.furnishing', size: [3800, 3200], icon: 'M12 4l2 4 4 .5-3 3 .8 4.5-3.8-2-3.8 2 .8-4.5-3-3 4-.5z' },
  { id: 'office', tool: 'myhouse.furnishing', size: [3500, 3000], icon: 'M3 12h18M5 12v8M19 12v8M8 4h8v5H8zM12 9v3' },
  { id: 'guest', tool: 'myhouse.furnishing', size: [3500, 3000], icon: 'M4 18v-5h16v5M4 13V9h6v4M6 18v2M18 18v2M17 5v4' },
  { id: 'hall', tool: 'myhouse.room', size: [4000, 1600], icon: 'M7 3h10v18H7zM14 12h.01' },
  { id: 'wardrobe', tool: 'myhouse.furnishing', size: [2200, 1800], icon: 'M5 3h14v18H5zM12 3v18M10 11v2M14 11v2' },
  { id: 'laundry', tool: 'myhouse.room', size: [2200, 1800], icon: 'M5 3h14v18H5zM5 7h14M12 15m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0' },
  { id: 'pantry', tool: 'myhouse.room', size: [1600, 1300], icon: 'M5 3h14v18H5zM5 9h14M5 15h14' },
  { id: 'toilet', tool: 'myhouse.bathroom', size: [1600, 1200], icon: 'M7 4h6v6H7zM6 10h10a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4zM9 14l-1 6h6l-1-6' },
  { id: 'utility', tool: 'myhouse.room', size: [2500, 2000], icon: 'M6 3h12v18H6zM12 11m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M9 17h6' },
  { id: 'garage', tool: 'myhouse.room', size: [6000, 3600], icon: 'M3 21V9l9-5 9 5v12M7 21v-8h10v8M7 16h10' },
];

export const roomKind = (id: string): RoomKind | undefined => ROOM_KINDS.find(k => k.id === id);
/** Gallery id of a room card (kept in the same favourites / recents lists as item kinds). */
export const roomCardId = (id: RoomKindId) => `room:${id}`;
export const kindOfCardId = (cardId: string): RoomKind | undefined => cardId.startsWith('room:') ? roomKind(cardId.slice(5)) : undefined;
