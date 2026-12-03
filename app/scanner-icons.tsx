import type { ReactNode, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function mark(art: ReactNode) {
  return function ScannerMark({ size = 18, ...props }: IconProps) {
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.55" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true" {...props}>{art}</svg>;
  };
}

export const Scanner = mark(<><path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6M3 12h18" /><path d="m10 8 7 4-7 4z" /></>);
export const Inspect = mark(<><path d="M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M6 12h12" /><path d="m10 10 2-2 2 2m-4 4 2 2 2-2" /></>);
export const Stop = mark(<><path d="M4 4h16v16H4z" /><path d="M9 9h6v6H9z" fill="currentColor" stroke="none" /></>);
export const Success = mark(<path d="M4 12l5 5L20 6m-7 11 7-7" />);
export const Caret = mark(<path d="m6 9 6 6 6-6M9 6h6" />);
export const Alert = mark(<><path d="m12 3 9 9-9 9-9-9zM12 7.5v5" /><path d="M12 16h.01" strokeWidth="2.2" /></>);
export const Duplicate = mark(<><path d="M8 7h11v13H8zM5 17H3V3h12v2m-4 6h5m-5 4h5" /></>);
export const ArchiveDown = mark(<><path d="M4 15v5h16v-5M12 3v11m-4-4 4 4 4-4M4 16h3m10 0h3" /></>);
export const ArchiveUp = mark(<><path d="M4 15v5h16v-5M12 14V3m-4 4 4-4 4 4M4 16h3m10 0h3" /></>);
export const PairLink = mark(<><path d="m10 7 3-3h5l2 2v5l-3 3M14 17l-3 3H6l-2-2v-5l3-3m1 6 8-8" /></>);
export const Filters = mark(<><path d="M3 5h18M6 12h12m-8 7h4M8 5v3m8 1v3m-4 4v3" /></>);
export const Progress = mark(<><path d="M12 3v5m6.4-2.4-3.5 3.5M21 12h-5m2.4 6.4-3.5-3.5M12 21v-5m-6.4 2.4 3.5-3.5M3 12h5m-2.4-6.4 3.5 3.5" opacity=".4" /><path d="M12 3v5m6.4-2.4-3.5 3.5M21 12h-5" /></>);
export const Bin = mark(<><path d="M3 7h18M8 7V3h8v4M6 10l1 11h10l1-11m-8 1v6m4-6v6" /></>);
export const SaveMark = mark(<path d="M6 3h12v18l-6-4-6 4zM9 10h6m-3-3v6" />);
export const FolderMark = mark(<path d="M3 19V5h6l2 3h10v11z" />);
export const SavedFolder = mark(<path d="M3 19V5h6l2 3h10v11zM9 13l2 2 4-4" />);
export const Sort = mark(<><path d="M4 6h10M4 12h8m-8 6h5m10-9v9m-3-3 3 3 3-3" /></>);
export const SortUp = mark(<><path d="M4 6h6m-6 6h8m-8 6h10m5 0V6m-3 3 3-3 3 3" /></>);
export const SortDown = mark(<><path d="M4 6h10M4 12h8m-8 6h6m9-12v12m-3-3 3 3 3-3" /></>);

export const chainMarks = {
  solana: mark(<path d="m4 6 3-3h13l-3 3zm0 5h13l3 3H7zm0 10 3-3h13l-3 3z" fill="currentColor" stroke="none" />),
  bsc: mark(<path d="m12 2 5 5-2 2-3-3-3 3-2-2zm-7 7 3 3-3 3-3-3zm14 0 3 3-3 3-3-3zm-7 0 3 3-3 3-3-3zm0 9 3-3 2 2-5 5-5-5 2-2z" fill="currentColor" stroke="none" />),
  ethereum: mark(<path d="M12 2 5 12l7 4 7-4zm0 17-7-4 7 7 7-7zM12 2v14M5 12l7-3 7 3" />),
};
