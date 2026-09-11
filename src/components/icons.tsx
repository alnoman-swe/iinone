import { forwardRef } from "react";
import type { Icon, IconProps } from "@phosphor-icons/react";
import * as P from "@phosphor-icons/react/dist/ssr";

/*
  The product's icon vocabulary. Phosphor glyphs, duotone by default: a soft
  tinted body under a crisp outline, so a glyph reads as a shape from across
  the room and not as a wire. The SSR build has no context, so it renders in
  server and client components alike; a call site may still pass
  `weight="fill"` (the active nav item) or `weight="bold"` when it wants to.
*/
const duo = (Glyph: Icon): Icon => {
  const D = forwardRef<SVGSVGElement, IconProps>((props, ref) => (
    <Glyph ref={ref} weight="duotone" {...props} />
  ));
  D.displayName = Glyph.displayName;
  return D;
};

export type { Icon } from "@phosphor-icons/react";

// Navigation and registers
export const Tray = duo(P.Tray);
export const Gavel = duo(P.Gavel);
export const ShieldCheck = duo(P.ShieldCheck);
export const Flag = duo(P.Flag);
export const Layout = duo(P.Layout);
export const SlidersHorizontal = duo(P.SlidersHorizontal);
export const Path = duo(P.Path);
export const Compass = duo(P.Compass);
export const MagnifyingGlass = duo(P.MagnifyingGlass);
export const ListMagnifyingGlass = duo(P.ListMagnifyingGlass);

// People and places
export const User = duo(P.User);
export const Users = duo(P.Users);
export const Buildings = duo(P.Buildings);
export const MapPin = duo(P.MapPin);
export const MapPinArea = duo(P.MapPinArea);
export const Globe = duo(P.Globe);
export const Handshake = duo(P.Handshake);
export const HardHat = duo(P.HardHat);

// Time
export const Clock = duo(P.Clock);
export const ClockCountdown = duo(P.ClockCountdown);
export const Calendar = duo(P.Calendar);
export const CalendarDots = duo(P.CalendarDots);
export const CalendarCheck = duo(P.CalendarCheck);
export const CalendarPlus = duo(P.CalendarPlus);
export const CalendarX = duo(P.CalendarX);

// Documents and money
export const FileText = duo(P.FileText);
export const FilePlus = duo(P.FilePlus);
export const FileXls = duo(P.FileXls);
export const ClipboardText = duo(P.ClipboardText);
export const ListChecks = duo(P.ListChecks);
export const Certificate = duo(P.Certificate);
export const Stamp = duo(P.Stamp);
export const Receipt = duo(P.Receipt);
export const CreditCard = duo(P.CreditCard);
export const Ruler = duo(P.Ruler);
export const Scales = duo(P.Scales);
export const Gauge = duo(P.Gauge);
export const Package = duo(P.Package);
export const StackSimple = duo(P.StackSimple);
export const FlowArrow = duo(P.FlowArrow);
export const HardDrives = duo(P.HardDrives);
export const Diamond = duo(P.Diamond);
export const Leaf = duo(P.Leaf);
export const Grains = duo(P.Grains);
export const Lock = duo(P.Lock);

// Communication
export const Envelope = duo(P.Envelope);
export const Phone = duo(P.Phone);
export const PhoneCall = duo(P.PhoneCall);
export const PaperPlaneTilt = duo(P.PaperPlaneTilt);
export const Bell = duo(P.Bell);
export const BellRinging = duo(P.BellRinging);
export const Printer = duo(P.Printer);
export const LinkSimple = duo(P.LinkSimple);
export const ArrowSquareOut = duo(P.ArrowSquareOut);
export const Copy = duo(P.Copy);

// Status
export const Check = duo(P.Check);
export const CheckCircle = duo(P.CheckCircle);
export const Info = duo(P.Info);
export const Warning = duo(P.Warning);
export const WarningCircle = duo(P.WarningCircle);
export const Prohibit = duo(P.Prohibit);
export const Sparkle = duo(P.Sparkle);
export const Power = duo(P.Power);
export const Sun = duo(P.Sun);
export const Moon = duo(P.Moon);

// Controls
export const Plus = duo(P.Plus);
export const X = duo(P.X);
export const Trash = duo(P.Trash);
export const PencilSimple = duo(P.PencilSimple);
export const DotsSixVertical = duo(P.DotsSixVertical);
export const Rows = duo(P.Rows);
export const ArrowRight = duo(P.ArrowRight);
export const ArrowsDownUp = duo(P.ArrowsDownUp);
export const ArrowsInLineHorizontal = duo(P.ArrowsInLineHorizontal);
export const KeyReturn = duo(P.KeyReturn);
export const CaretDown = duo(P.CaretDown);
export const CaretUp = duo(P.CaretUp);
export const CaretLeft = duo(P.CaretLeft);
export const CaretRight = duo(P.CaretRight);
