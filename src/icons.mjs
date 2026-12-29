import {createElement, BookMarked, FlaskConical, SquareTerminal, NotebookPen, MapPin, GraduationCap, UsersRound,
 ClipboardCheck, CircleAlert, CircleCheck, ShieldCheck, BookOpenText, FileArchive, FolderInput, BookText,
 Bookmark, PanelLeft, FolderOpen, Files, FileText, Folder, FolderClosed, ListTree,
 List, Search, FilePlus2, Save, Settings2, Settings, ChevronRight, ChevronDown, ChevronLeft, ChevronUp,
 Ellipsis, EllipsisVertical, Sun, Moon, Monitor, ChevronsDownUp, ChevronsUpDown, X, ArrowDown, ArrowUp,
 ArrowLeft, ArrowRight, Replace, ReplaceAll, CaseSensitive, Regex, WholeWord, BetweenHorizontalEnd, BetweenVerticalEnd,
 AlignLeft, AlignCenter, AlignRight, Columns2, Rows2, Minus, Plus, Trash2, CodeXml, ClipboardCopy, Check, PenLine, Focus,
 BookOpen, Copy, Link2, FileOutput, FileSearch, ScanText, Type, TextCursor, Info, ImagePlus, Table2, History, FileCode2,
 MoreHorizontal, ArrowUpRight, ZoomIn, CircleHelp, FileDown, Printer, PanelRight, TextSearch, ListFilter} from 'lucide';

const names = {BookMarked, FlaskConical, SquareTerminal, NotebookPen, MapPin, GraduationCap, UsersRound,
  ClipboardCheck, CircleAlert, CircleCheck, ShieldCheck, BookOpenText, FileArchive, FolderInput, BookText,
  Bookmark, PanelLeft, FolderOpen, Files, FileText, Folder, FolderClosed, ListTree, List, Search, FilePlus2,
  Save, Settings2, Settings, ChevronRight, ChevronDown, ChevronLeft, ChevronUp, Ellipsis, EllipsisVertical, Sun, Moon,
  Monitor, ChevronsDownUp, ChevronsUpDown, X, ArrowDown, ArrowUp, ArrowLeft, ArrowRight, Replace, ReplaceAll,
  CaseSensitive, Regex, WholeWord, BetweenHorizontalEnd, BetweenVerticalEnd, AlignLeft, AlignCenter, AlignRight,
  Columns2, Rows2, Minus, Plus, Trash2, CodeXml, ClipboardCopy, Check, PenLine, Focus, BookOpen, Copy, Link2,
  FileOutput, FileSearch, ScanText, Type, TextCursor, Info, ImagePlus, Table2, History, FileCode2, MoreHorizontal,
  ArrowUpRight, ZoomIn, CircleHelp, FileDown, Printer, PanelRight, TextSearch, ListFilter};
export function icon(name,size=16) {
  const node=createElement(names[name]||names.Info);
  node.setAttribute('width',size);
  node.setAttribute('height',size);
  node.setAttribute('stroke-width','1.75');
  node.setAttribute('aria-hidden','true');
  return node;
}
export function fillIcons(root=document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    el.replaceWith(icon(el.dataset.icon,Number(el.dataset.size)||16));
  }
}
export function button(name,title,callback,size=15) {
  const b=document.createElement('button');
  b.type='button';b.title=title;b.ariaLabel=title;
  b.append(icon(name,size));b.onclick=callback;
  return b;
}
