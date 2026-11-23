import { forwardRef } from "react";
import { HugeiconsIcon, type HugeiconsProps, type IconSvgElement } from "@hugeicons/react";
import {
  Alert02Icon,
  Award01Icon,
  Wallet01Icon,
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CloudUploadIcon,
  Download01Icon,
  ArrowUp01Icon,
  ArrowUpDownIcon,
  Redo02Icon,
  Undo02Icon,
  Building06Icon,
  Calendar01Icon,
  Calendar03Icon,
  CalendarAdd01Icon,
  CalendarCheck01Icon,
  CalendarRemove01Icon,
  Call02Icon,
  Cancel01Icon,
  CancelCircleIcon,
  Certificate01Icon,
  ContactBookIcon,
  CheckListIcon,
  CheckmarkCircle02Icon,
  ClipboardIcon,
  Clock01Icon,
  CompassIcon,
  Copy01Icon,
  CornerDownLeftIcon,
  CreditCardIcon,
  Database01Icon,
  Delete02Icon,
  Diamond01Icon,
  DragDropVerticalIcon,
  File01Icon,
  FileAddIcon,
  FileSearchIcon,
  Flag02Icon,
  GaugeIcon,
  GlobalIcon,
  HandshakeIcon,
  HardHatIcon,
  HourglassIcon,
  InboxIcon,
  InformationCircleIcon,
  Invoice01Icon,
  JusticeScale01Icon,
  KanbanIcon,
  Layers01Icon,
  LayoutTemplateIcon,
  Leaf01Icon,
  Legal01Icon,
  Link01Icon,
  LinkSquare01Icon,
  Location01Icon,
  LockIcon,
  Mail01Icon,
  MapsLocation01Icon,
  Moon02Icon,
  Notification01Icon,
  Notification02Icon,
  Package01Icon,
  PencilEdit01Icon,
  SignatureIcon,
  PlusSignIcon,
  PowerIcon,
  PrinterIcon,
  Route01Icon,
  RowsThreeIcon,
  RulerIcon,
  Search01Icon,
  SentIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  Stamp01Icon,
  Sun01Icon,
  TelephoneIcon,
  Tick02Icon,
  User02Icon,
  UserGroupIcon,
  WheatIcon,
  WorkflowSquare01Icon,
  Xls01Icon,
} from "@hugeicons/core-free-icons";

/*
  The product's icon vocabulary. Hugeicons stroke-rounded: one uniform 1.5
  stroke, rounded caps, no fill anywhere, so a glyph reads as a line drawing at
  any size and never competes with the text beside it.

  Names here are the product's, not the library's, and the mapping is
  deliberate: a call site says `Receipt` and does not care that Hugeicons files
  that drawing under `Invoice01`. Swapping the underlying set again is this file
  and nothing else.

  Every glyph is `currentColor`, so colour comes from the parent — there is no
  weight or variant to pass. The library renders plain SVG with no context, so
  server and client components can both use these.
*/

export type IconProps = Omit<HugeiconsProps, "icon" | "altIcon" | "showAlt">;
export type Icon = ReturnType<typeof glyph>;

const glyph = (data: IconSvgElement, name: string) => {
  const G = forwardRef<SVGSVGElement, IconProps>(({ size = 24, ...props }, ref) => (
    <HugeiconsIcon
      ref={ref}
      icon={data}
      size={size}
      // The 1.5 stroke is in a 24-unit box, so it thins with the glyph: at 13px
      // it renders under a device pixel and greys out next to the text. Below
      // 16px pin it to a true 1.5px instead. At 16 and up the library's own
      // proportions are right and get left alone.
      {...(Number(size) < 16 ? { strokeWidth: 1.5, absoluteStrokeWidth: true } : {})}
      {...props}
    />
  ));
  G.displayName = name;
  return G;
};

// Navigation and registers
export const Tray = glyph(InboxIcon, "Tray");
export const Gavel = glyph(Legal01Icon, "Gavel");
export const Award = glyph(Award01Icon, "Award");
export const Wallet = glyph(Wallet01Icon, "Wallet");
export const ShieldCheck = glyph(ShieldCheckIcon, "ShieldCheck");
export const Flag = glyph(Flag02Icon, "Flag");
export const AddressBook = glyph(ContactBookIcon, "AddressBook");
export const Kanban = glyph(KanbanIcon, "Kanban");
export const Layout = glyph(LayoutTemplateIcon, "Layout");
export const SlidersHorizontal = glyph(SlidersHorizontalIcon, "SlidersHorizontal");
export const Path = glyph(Route01Icon, "Path");
export const Compass = glyph(CompassIcon, "Compass");
export const MagnifyingGlass = glyph(Search01Icon, "MagnifyingGlass");
export const ListMagnifyingGlass = glyph(FileSearchIcon, "ListMagnifyingGlass");

// People and places
export const User = glyph(User02Icon, "User");
export const Users = glyph(UserGroupIcon, "Users");
export const Buildings = glyph(Building06Icon, "Buildings");
export const MapPin = glyph(Location01Icon, "MapPin");
export const MapPinArea = glyph(MapsLocation01Icon, "MapPinArea");
export const Globe = glyph(GlobalIcon, "Globe");
export const Handshake = glyph(HandshakeIcon, "Handshake");
export const HardHat = glyph(HardHatIcon, "HardHat");

// Time
export const Clock = glyph(Clock01Icon, "Clock");
export const ClockCountdown = glyph(HourglassIcon, "ClockCountdown");
export const Calendar = glyph(Calendar01Icon, "Calendar");
export const CalendarDots = glyph(Calendar03Icon, "CalendarDots");
export const CalendarCheck = glyph(CalendarCheck01Icon, "CalendarCheck");
export const CalendarPlus = glyph(CalendarAdd01Icon, "CalendarPlus");
export const CalendarX = glyph(CalendarRemove01Icon, "CalendarX");

// Documents and money
export const FileText = glyph(File01Icon, "FileText");
export const FilePlus = glyph(FileAddIcon, "FilePlus");
export const FileXls = glyph(Xls01Icon, "FileXls");
export const ClipboardText = glyph(ClipboardIcon, "ClipboardText");
export const ListChecks = glyph(CheckListIcon, "ListChecks");
export const Certificate = glyph(Certificate01Icon, "Certificate");
export const Stamp = glyph(Stamp01Icon, "Stamp");
export const Receipt = glyph(Invoice01Icon, "Receipt");
export const CreditCard = glyph(CreditCardIcon, "CreditCard");
export const Ruler = glyph(RulerIcon, "Ruler");
export const Scales = glyph(JusticeScale01Icon, "Scales");
export const Gauge = glyph(GaugeIcon, "Gauge");
export const Package = glyph(Package01Icon, "Package");
export const StackSimple = glyph(Layers01Icon, "StackSimple");
export const FlowArrow = glyph(WorkflowSquare01Icon, "FlowArrow");
export const HardDrives = glyph(Database01Icon, "HardDrives");
export const Diamond = glyph(Diamond01Icon, "Diamond");
export const Leaf = glyph(Leaf01Icon, "Leaf");
export const Grains = glyph(WheatIcon, "Grains");
export const Lock = glyph(LockIcon, "Lock");

// Communication
export const Envelope = glyph(Mail01Icon, "Envelope");
export const Phone = glyph(TelephoneIcon, "Phone");
export const PhoneCall = glyph(Call02Icon, "PhoneCall");
export const PaperPlaneTilt = glyph(SentIcon, "PaperPlaneTilt");
export const Bell = glyph(Notification01Icon, "Bell");
export const BellRinging = glyph(Notification02Icon, "BellRinging");
export const Printer = glyph(PrinterIcon, "Printer");
export const UploadIcon = glyph(CloudUploadIcon, "UploadIcon");
export const DownloadSimple = glyph(Download01Icon, "DownloadSimple");
export const LinkSimple = glyph(Link01Icon, "LinkSimple");
export const ArrowSquareOut = glyph(LinkSquare01Icon, "ArrowSquareOut");
export const Copy = glyph(Copy01Icon, "Copy");

// Status
export const Check = glyph(Tick02Icon, "Check");
export const CheckCircle = glyph(CheckmarkCircle02Icon, "CheckCircle");
export const Info = glyph(InformationCircleIcon, "Info");
export const Warning = glyph(Alert02Icon, "Warning");
export const WarningCircle = glyph(AlertCircleIcon, "WarningCircle");
export const Prohibit = glyph(CancelCircleIcon, "Prohibit");
export const Sparkle = glyph(SparklesIcon, "Sparkle");
export const Power = glyph(PowerIcon, "Power");
export const Sun = glyph(Sun01Icon, "Sun");
export const Moon = glyph(Moon02Icon, "Moon");

// Controls
export const Plus = glyph(PlusSignIcon, "Plus");
export const X = glyph(Cancel01Icon, "X");
export const Trash = glyph(Delete02Icon, "Trash");
export const PencilSimple = glyph(PencilEdit01Icon, "PencilSimple");
export const Signature = glyph(SignatureIcon, "Signature");
export const DotsSixVertical = glyph(DragDropVerticalIcon, "DotsSixVertical");
export const Rows = glyph(RowsThreeIcon, "Rows");
export const ArrowRight = glyph(ArrowRight01Icon, "ArrowRight");
export const ArrowsDownUp = glyph(ArrowUpDownIcon, "ArrowsDownUp");
export const ArrowUUpLeft = glyph(Undo02Icon, "ArrowUUpLeft");
export const ArrowUUpRight = glyph(Redo02Icon, "ArrowUUpRight");
export const KeyReturn = glyph(CornerDownLeftIcon, "KeyReturn");
export const CaretDown = glyph(ArrowDown01Icon, "CaretDown");
export const CaretUp = glyph(ArrowUp01Icon, "CaretUp");
export const CaretLeft = glyph(ArrowLeft01Icon, "CaretLeft");
export const CaretRight = glyph(ArrowRight01Icon, "CaretRight");
