// Pictures that Heroicons does not have.

const Icon = ({ children }: { children: React.ReactNode }) => (
  <svg
    aria-hidden
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="size-5"
  >
    {children}
  </svg>
)

export const RowsIcon = () => (
  <Icon>
    <rect x="3" y="4" width="14" height="4.5" rx="1" />
    <path d="M3 12H17M3 15.5H17" />
  </Icon>
)

export const ColumnsIcon = () => (
  <Icon>
    <rect x="3" y="3" width="4.5" height="14" rx="1" />
    <path d="M11.5 3V17M15.5 3V17" />
  </Icon>
)
