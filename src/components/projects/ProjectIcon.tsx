import {
  AlarmClock, Accessibility, Activity, AppWindow, Archive, Atom, Ban, Binoculars, Bird, Blocks, Book, BookOpenText, Bookmark, Box, Braces,
  Brush, BrushCleaning, Bug, Calculator, Calendar, Camera, CaseSensitive, ChartColumn, ChartLine, Clipboard, Clock, Cloud, Code, Coffee,
  Computer, ConciergeBell, CreditCard, Database, Dna, Eraser, Eye, FaceSlightlySmiling, Feather, File, Flag, FlaskConical, Folder, Ghost, Gift,
  Globe, GraduationCap, Hammer, Hand, HandHeart, Hash, Heart, Highlighter, House, IdCard, Image, Images, Key, Keyboard, Landmark, Library,
  Lightbulb, ListChecks, Lock, Mail, Mailbox, MapPin, Megaphone, Mic, Monitor, Moon, MoonStar, Network, Orbit, PaintBucket, Palette, Percent,
  Phone, Pipette, Pointer, Presentation, Printer, Ruler, ScanEye, Scale, Scroll, Send, Shapes, Sheet, Signpost, Smartphone, Speaker, Star,
  StickyNote, Sun, Sunrise, Table, Target, Thermometer, ThumbsUp, Ticket, Timer, Users, Video, Wrench, Zap,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PROJECT_COLORS, projectLook, type ProjectIconId } from "@/lib/projects/projectLook";

/** The icon of Projects itself (the sidebar's nav row, the empty page): a stacked tray, as in
 *  Claude's Projects. A project's own icon is ProjectBadge. */
export const ProjectIcon = Archive;

/** "No colour" in the picker. */
export const NoColorIcon = Ban;

/** Claude's project icons drawn with lucide, the closest glyph to each. */
export const PROJECT_ICON_COMPONENTS: Record<ProjectIconId, LucideIcon> = {
  Projects: Archive, Folder, Code, Database, HandHeart, Beaker: FlaskConical, Wrench, Activity, Chart: ChartColumn, Team: Users, Users,
  Book, Box, Note: StickyNote, File, Lightbulb, Palette, Star, Flag, Home: House, Sun, Clock, Calendar, Scroll, Moon, MoonStars: MoonStar,
  SunHorizon: Sunrise, Owl: Bird, Atom, DNA: Dna, Orbit, Globe, Cloud, Hammer, Key, Lock, Camera, Microphone: Mic, CoffeeCup: Coffee, Gift,
  Ghost, GraduationCap, Library, Spreadsheet: Sheet, Slides: Presentation, Checklist: ListChecks, Clipboard, Image, Bookmark, Bank: Landmark,
  Signpost, MapPin, Mailbox, Heart, Lightning: Zap, Shapes, Goal: Target, Scale, Eye, Binoculars, Bullhorn: Megaphone, PaperPlane: Send,
  ChartLine, Timer, Computer: Monitor, ComputerClassic: Computer, Keyboard, MobilePhone: Smartphone, Phone, Table, Diagram: Network,
  Email: Mail, CreditCard, Ticket, BookText: BookOpenText, ID: IdCard, Smiley: FaceSlightlySmiling, Speaker, Recording: Video,
  Alarm: AlarmClock, ThumbsUp, Temperature: Thermometer, Eraser, EyeDropper: Pipette, TextHighlight: Highlighter, Styles: Feather, Images,
  Concierge: ConciergeBell, TextAa: CaseSensitive, Workspace: Blocks, CodeBrackets: Braces, FrameHash: Hash, Press: Pointer, EyeFrame: ScanEye,
  Brush, PaintBucket, Broom: BrushCleaning, Ruler, Printer, HandWave: Hand, Window: AppWindow, Accessibility, Numbers: Calculator,
  PercentSign: Percent, Bug,
};

/** A project's icon in its colour, on a square tinted with it (`bare`: the glyph alone, for the
 *  sidebar's rows). Without a colour, the grey of the interface. */
export function ProjectBadge({ project, size = 32, bare = false, className }: { project: { icon?: string; color?: string }; size?: number; bare?: boolean; className?: string }) {
  const look = projectLook(project);
  const Icon = PROJECT_ICON_COMPONENTS[look.icon];
  const color = look.color ? PROJECT_COLORS[look.color] : undefined;
  const glyph = Math.round(size * (bare ? 1 : 0.5));
  if (bare) return <Icon aria-hidden className={cn("shrink-0", !color && "text-text-300", className)} style={{ width: glyph, height: glyph, color }} strokeWidth={1.75} />;
  return (
    <span
      aria-hidden
      className={cn("flex shrink-0 items-center justify-center rounded-[6px]", !color && "bg-bg-200 text-text-300", className)}
      style={color ? { width: size, height: size, color, backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)` } : { width: size, height: size }}
    >
      <Icon style={{ width: glyph, height: glyph }} strokeWidth={1.75} />
    </span>
  );
}
