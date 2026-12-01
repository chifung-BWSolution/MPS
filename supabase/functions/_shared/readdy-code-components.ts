export type AccordionItem = {
  question: string;
  answer: string;
};

export type AccordionWidgetSpec = {
  kind: "accordion";
  items: AccordionItem[];
  defaultOpenIndex: number;
  allowMultiple?: boolean;
  questionColor?: string;
  activeQuestionColor?: string;
  answerColor?: string;
  borderColor?: string;
  fontFamily?: string;
  questionFontSize?: number;
  answerFontSize?: number;
};

export type CarouselSlide = {
  src: string;
  alt?: string;
};

export type CarouselWidgetSpec = {
  kind: "carousel";
  slides: CarouselSlide[];
  contrastOverlay?: boolean;
  intervalSec?: number;
  autoplay?: boolean;
  showDots?: boolean;
  dotColor?: string;
  activeDotColor?: string;
  objectFit?: string;
};

export type MobileMenuLink = {
  label: string;
  href: string;
};

export type MobileMenuWidgetSpec = {
  kind: "mobile-menu";
  links: MobileMenuLink[];
  ctaLabel?: string;
  ctaHref?: string;
  iconColor?: string;
  bgColor?: string;
  textColor?: string;
  accentColor?: string;
  fontFamily?: string;
};

export type NavDropdownItem = {
  label: string;
  href: string;
};

export type NavDropdownWidgetSpec = {
  kind: "nav-dropdown";
  label: string;
  items: NavDropdownItem[];
  textColor?: string;
  triggerBg?: string;
  panelBg?: string;
  panelTextColor?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  borderRadius?: number;
};

export type SafeBlock = {
  tag: "div" | "span" | "p" | "h1" | "h2" | "h3" | "h4" | "ul" | "li" | "a" | "img";
  text?: string;
  href?: string;
  src?: string;
  alt?: string;
  style?: Record<string, string | number>;
  children?: SafeBlock[];
};

export type TabPanelItem = {
  label: string;
  blocks: SafeBlock[];
};

export type TabsWidgetSpec = {
  kind: "tabs";
  tabs: TabPanelItem[];
  layout?: "horizontal" | "vertical";
  align?: "left" | "center";
  tabBg?: string;
  activeTabBg?: string;
  tabTextColor?: string;
  activeTabTextColor?: string;
  borderColor?: string;
  panelBg?: string;
  fontFamily?: string;
};

export type MarqueeItem = {
  text?: string;
  subtext?: string;
  imageSrc?: string;
  href?: string;
};

export type MarqueeWidgetSpec = {
  kind: "marquee";
  items: MarqueeItem[];
  speedSec?: number;
  gap?: number;
  direction?: "left" | "right";
  pauseOnHover?: boolean;
  bgColor?: string;
  textColor?: string;
  accentColor?: string;
  borderColor?: string;
  fontFamily?: string;
  itemHeight?: number;
};

export type StateSwitchState = {
  label: string;
  blocks: SafeBlock[];
  portrait?: { src: string; alt: string; aspectRatio: number; caption?: string };
  thumbnailSrc?: string;
};

export type StateSwitchWidgetSpec = {
  kind: "state-switch";
  states: StateSwitchState[];
  triggerBg?: string;
  activeTriggerBg?: string;
  triggerTextColor?: string;
  activeTriggerTextColor?: string;
  borderColor?: string;
  bgColor?: string;
  fontFamily?: string;
};

export type FormFieldType =
  | "text"
  | "email"
  | "tel"
  | "number"
  | "date"
  | "url"
  | "textarea"
  | "select"
  | "checkbox"
  | "radio";

export type FormFieldSpec = {
  name: string;
  label?: string;
  type: FormFieldType;
  placeholder?: string;
  required?: boolean;
  options?: string[];
  rows?: number;
  span?: 1 | 2;
};

export type FormWidgetSpec = {
  kind: "form";
  fields: FormFieldSpec[];
  columns?: 1 | 2;
  submitLabel?: string;
  successMessage?: string;
  actionUrl?: string;
  mailtoEmail?: string;
  bgColor?: string;
  inputBgColor?: string;
  textColor?: string;
  labelColor?: string;
  borderColor?: string;
  buttonBgColor?: string;
  buttonTextColor?: string;
  borderRadius?: number;
  fontFamily?: string;
};

export type CardSliderItem = {
  kind?: "media" | "cta" | "custom";
  imageSrc?: string;
  badgeLeft?: string;
  badgeRight?: string;
  badgeRightBg?: string;
  title?: string;
  subtitle?: string;
  ctaLabel?: string;
  href?: string;
  cardBg?: string;
  borderColor?: string;
  textColor?: string;
  mutedColor?: string;
  accentColor?: string;
  blocks?: SafeBlock[];
};

export type CardSliderWidgetSpec = {
  kind: "card-slider";
  cards: CardSliderItem[];
  cardWidth?: number;
  cardHeight?: number;
  gap?: number;
  borderRadius?: number;
  showArrows?: boolean;
  arrowBg?: string;
  arrowColor?: string;
  arrowBorderColor?: string;
  accentColor?: string;
  fontFamily?: string;
};

export type EmbedWidgetSpec = {
  kind: "embed";
  src: string;
  title?: string;
  borderRadius?: number;
  borderColor?: string;
  bgColor?: string;
};

export type ChromeNodeRole =
  | "topbar"
  | "brand"
  | "nav"
  | "nav-link"
  | "dropdown-trigger"
  | "cta"
  | "lang-switcher"
  | "mobile-trigger"
  | "columns"
  | "contact"
  | "bottom-bar";

export type ChromeTreeNode = {
  tag: string;
  role?: ChromeNodeRole;
  dropdownIndex?: number;
  href?: string;
  target?: string;
  rel?: string;
  src?: string;
  alt?: string;
  ariaLabel?: string;
  text?: string;
  attrs?: Record<string, string | number>;
  style?: Record<string, string | number>;
  children?: ChromeTreeNode[];
};

export type NavbarNavChild = {
  label: string;
  href: string;
};

export type NavbarNavItem = {
  label: string;
  href?: string;
  children?: NavbarNavChild[];
};

export type NavbarWidgetSpec = {
  kind: "navbar";
  locale?: string;
  useSharedPreset?: boolean;
  brandName?: string;
  brandSubtitle?: string;
  brandLogoSrc?: string;
  brandLogoHeight?: number;
  brandHref?: string;
  items?: NavbarNavItem[];
  mobileLinks?: NavbarNavChild[];
  ctaLabel?: string;
  ctaHref?: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  langLinks?: NavbarNavChild[];
  showTopBar?: boolean;
  showDropdowns?: boolean;
  showMobileMenu?: boolean;
  showCta?: boolean;
  showLangSwitcher?: boolean;
  layoutStyle?: "split" | "centered" | "left";
  positionMode?: "fixed" | "sticky" | "relative";
  mobileBreakpoint?: number;
  height?: number;
  maxWidth?: number;
  paddingX?: number;
  navGap?: number;
  bgColor?: string;
  scrolledBgColor?: string;
  textColor?: string;
  scrolledTextColor?: string;
  brandColor?: string;
  activeLinkColor?: string;
  accentColor?: string;
  borderColor?: string;
  shadow?: string;
  scrolledShadow?: string;
  backdropBlur?: number;
  scrolledBackdropBlur?: number;
  scrollStyleEnabled?: boolean;
  scrollOffset?: number;
  fontFamily?: string;
  brandFontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  ctaBgColor?: string;
  ctaTextColor?: string;
  ctaBorderColor?: string;
  ctaBorderRadius?: number;
  dropdownBg?: string;
  dropdownTextColor?: string;
  dropdownRadius?: number;
  dropdownShadow?: string;
  drawerBg?: string;
  drawerTextColor?: string;
  customCss?: string;
  desktopTree?: ChromeTreeNode;
  tabletTree?: ChromeTreeNode;
  mobileTree?: ChromeTreeNode;
  captureVersion?: number;
};

export type FooterLink = {
  label: string;
  href?: string;
};

export type FooterColumn = {
  title: string;
  links: FooterLink[];
};

export type FooterWidgetSpec = {
  kind: "footer";
  locale?: string;
  useSharedPreset?: boolean;
  brandName?: string;
  brandLogoSrc?: string;
  brandLogoHeight?: number;
  brandHref?: string;
  tagline?: string;
  contactTitle?: string;
  contactLines?: FooterLink[];
  quickTitle?: string;
  quickLinks?: FooterLink[];
  columns?: FooterColumn[];
  buttons?: Array<{ label: string; href?: string; variant?: "primary" | "secondary" }>;
  copyright?: string;
  company?: string;
  legalLinks?: FooterLink[];
  showBrand?: boolean;
  showContact?: boolean;
  showColumns?: boolean;
  showCta?: boolean;
  showBottomBar?: boolean;
  bgColor?: string;
  textColor?: string;
  mutedTextColor?: string;
  headingColor?: string;
  accentColor?: string;
  borderColor?: string;
  ctaBgColor?: string;
  ctaTextColor?: string;
  fontFamily?: string;
  headingFontFamily?: string;
  fontSize?: number;
  maxWidth?: number;
  paddingY?: number;
  paddingX?: number;
  columnGap?: number;
  customCss?: string;
  desktopTree?: ChromeTreeNode;
  mobileTree?: ChromeTreeNode;
  captureVersion?: number;
};

export type SharedChromePresets = {
  navbar?: Record<string, NavbarWidgetSpec>;
  footer?: Record<string, FooterWidgetSpec>;
  updatedAt?: string;
};

export type WidgetSpec =
  | AccordionWidgetSpec
  | CarouselWidgetSpec
  | MobileMenuWidgetSpec
  | NavDropdownWidgetSpec
  | TabsWidgetSpec
  | MarqueeWidgetSpec
  | StateSwitchWidgetSpec
  | FormWidgetSpec
  | CardSliderWidgetSpec
  | EmbedWidgetSpec
  | NavbarWidgetSpec
  | FooterWidgetSpec;

export type CodeComponentBundle = {
  filePath: string;
  source: string;
};

export function normalizeChromeLocale(locale?: string): string {
  const cleaned = String(locale || "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "default";
}

function serializePresetJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/<\/script/gi, "<\\/script")
    .replace(/<\/style/gi, "<\\/style")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

const ACCORDION_SOURCE = `import * as React from "react"
import { addPropertyControls, ControlType } from "framer"

/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight auto
 */
export default function ReaddyAccordion(props: {
    itemsJson: string
    defaultOpenIndex: number
    allowMultiple: boolean
    questionColor: string
    activeQuestionColor: string
    answerColor: string
    borderColor: string
    fontFamily: string
    questionFontSize: number
    answerFontSize: number
    style?: React.CSSProperties
}) {
    const items = React.useMemo(() => {
        try {
            const parsed = JSON.parse(props.itemsJson || "[]")
            return Array.isArray(parsed)
                ? parsed.filter((item) => item && typeof item.question === "string" && item.question.trim())
                : []
        } catch {
            return []
        }
    }, [props.itemsJson])

    const [openSet, setOpenSet] = React.useState<number[]>(() =>
        props.defaultOpenIndex >= 0 && props.defaultOpenIndex < items.length ? [props.defaultOpenIndex] : []
    )

    React.useEffect(() => {
        setOpenSet(props.defaultOpenIndex >= 0 && props.defaultOpenIndex < items.length ? [props.defaultOpenIndex] : [])
    }, [props.defaultOpenIndex, items.length])

    const toggle = (index: number) => {
        setOpenSet((prev) => {
            const isOpen = prev.includes(index)
            if (isOpen) return prev.filter((item) => item !== index)
            return props.allowMultiple ? [...prev, index] : [index]
        })
    }

    return (
        <div
            style={{
                width: "100%",
                display: "flex",
                flexDirection: "column",
                fontFamily: props.fontFamily || "inherit",
                ...props.style,
            }}
        >
            {items.map((item, index) => {
                const isOpen = openSet.includes(index)
                const border = "1px solid " + (props.borderColor || "rgba(0, 0, 0, 0.1)")
                return (
                    <div
                        key={index}
                        style={{
                            borderTop: index === 0 ? border : undefined,
                            borderBottom: border,
                        }}
                    >
                        <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => toggle(index)}
                            style={{
                                width: "100%",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 16,
                                padding: "20px 0",
                                background: "transparent",
                                border: "none",
                                cursor: "pointer",
                                textAlign: "left",
                                fontFamily: "inherit",
                            }}
                        >
                            <span
                                style={{
                                    color: isOpen ? props.activeQuestionColor : props.questionColor,
                                    fontSize: props.questionFontSize || 16,
                                    fontWeight: 500,
                                    lineHeight: 1.5,
                                    transition: "color 0.2s ease",
                                }}
                            >
                                {item.question}
                            </span>
                            <span
                                aria-hidden="true"
                                style={{
                                    width: 28,
                                    height: 28,
                                    minWidth: 28,
                                    borderRadius: "9999px",
                                    border: "1px solid " + (isOpen ? props.activeQuestionColor : props.borderColor),
                                    color: isOpen ? props.activeQuestionColor : props.questionColor,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    fontSize: 16,
                                    lineHeight: 1,
                                    transition: "all 0.2s ease",
                                }}
                            >
                                {isOpen ? "×" : "+"}
                            </span>
                        </button>
                        {isOpen && item.answer ? (
                            <div
                                style={{
                                    paddingBottom: 20,
                                    color: props.answerColor,
                                    fontSize: props.answerFontSize || 14,
                                    lineHeight: 1.75,
                                    whiteSpace: "pre-line",
                                }}
                            >
                                {item.answer}
                            </div>
                        ) : null}
                    </div>
                )
            })}
        </div>
    )
}

ReaddyAccordion.defaultProps = {
    itemsJson: JSON.stringify([
        { question: "最少要幾耐前預約？", answer: "一般活動建議最少四至六星期前聯絡我們。" },
        { question: "預算不多，可以只找一位司儀或模特兒嗎？", answer: "可以，我們支援單人及完整團隊配置。" },
    ]),
    defaultOpenIndex: 0,
    allowMultiple: false,
    questionColor: "#2d2725",
    activeQuestionColor: "#ac2536",
    answerColor: "#5c534f",
    borderColor: "rgba(45, 39, 37, 0.14)",
    fontFamily: "Noto Sans TC, sans-serif",
    questionFontSize: 16,
    answerFontSize: 14,
}

addPropertyControls(ReaddyAccordion, {
    itemsJson: { type: ControlType.String, title: "Items JSON", displayTextArea: true },
    defaultOpenIndex: { type: ControlType.Number, title: "Default Open", min: -1, max: 30, step: 1 },
    allowMultiple: { type: ControlType.Boolean, title: "Allow Multiple" },
    questionColor: { type: ControlType.Color, title: "Question Color" },
    activeQuestionColor: { type: ControlType.Color, title: "Active Color" },
    answerColor: { type: ControlType.Color, title: "Answer Color" },
    borderColor: { type: ControlType.Color, title: "Border Color" },
    fontFamily: { type: ControlType.String, title: "Font Family" },
    questionFontSize: { type: ControlType.Number, title: "Question Size", min: 12, max: 32, step: 1 },
    answerFontSize: { type: ControlType.Number, title: "Answer Size", min: 12, max: 24, step: 1 },
})
`;

const CAROUSEL_SOURCE = `import * as React from "react"
import { addPropertyControls, ControlType } from "framer"

/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight any-prefer-fixed
 */
export default function ReaddyCarousel(props: {
    slidesJson: string
    contrastOverlay?: boolean
    intervalSec: number
    autoplay: boolean
    showDots: boolean
    dotColor: string
    activeDotColor: string
    objectFit: "cover" | "contain"
    style?: React.CSSProperties
}) {
    const slides = React.useMemo(() => {
        try {
            const parsed = JSON.parse(props.slidesJson || "[]")
            return Array.isArray(parsed)
                ? parsed.filter((item) => item && typeof item.src === "string" && /^https?:/i.test(item.src))
                : []
        } catch {
            return []
        }
    }, [props.slidesJson])

    const [active, setActive] = React.useState(0)

    React.useEffect(() => {
        setActive(0)
    }, [slides.length])

    React.useEffect(() => {
        if (!props.autoplay || slides.length <= 1) return
        const ms = Math.max(1500, (props.intervalSec || 5) * 1000)
        const timer = setInterval(() => {
            setActive((prev) => (prev + 1) % slides.length)
        }, ms)
        return () => clearInterval(timer)
    }, [props.autoplay, props.intervalSec, slides.length])

    return (
        <div
            style={{
                position: "relative",
                width: "100%",
                height: "100%",
                overflow: "hidden",
                ...props.style,
            }}
        >
            {slides.map((slide, index) => (
                <img
                    key={slide.src + "-" + index}
                    src={slide.src}
                    alt={slide.alt || ""}
                    style={{
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                        objectFit: props.objectFit || "cover",
                        opacity: index === active ? 1 : 0,
                        transition: "opacity 0.7s ease-in-out",
                        pointerEvents: "none",
                    }}
                />
            ))}
            {props.contrastOverlay && slides.length > 0 ? (
                <div
                    aria-hidden="true"
                    data-readdy-carousel-contrast=""
                    style={{
                        position: "absolute",
                        inset: 0,
                        background: "linear-gradient(90deg, rgba(0, 0, 0, 0.68), rgba(0, 0, 0, 0.59))",
                        pointerEvents: "none",
                    }}
                />
            ) : null}
            {props.showDots && slides.length > 1 ? (
                <div
                    style={{
                        position: "absolute",
                        right: 24,
                        bottom: 24,
                        zIndex: 10,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                    }}
                >
                    {slides.map((_, index) => {
                        const isActive = index === active
                        return (
                            <button
                                key={index}
                                type="button"
                                aria-label={"Slide " + (index + 1)}
                                onClick={() => setActive(index)}
                                style={{
                                    width: isActive ? 24 : 8,
                                    height: 6,
                                    borderRadius: 9999,
                                    border: "none",
                                    padding: 0,
                                    cursor: "pointer",
                                    backgroundColor: isActive ? props.activeDotColor : props.dotColor,
                                    transition: "all 0.25s ease",
                                }}
                            />
                        )
                    })}
                </div>
            ) : null}
        </div>
    )
}

ReaddyCarousel.defaultProps = {
    slidesJson: JSON.stringify([]),
    contrastOverlay: false,
    intervalSec: 5,
    autoplay: true,
    showDots: true,
    dotColor: "rgba(255, 255, 255, 0.45)",
    activeDotColor: "#ffffff",
    objectFit: "cover",
}

addPropertyControls(ReaddyCarousel, {
    slidesJson: { type: ControlType.String, title: "Slides JSON", displayTextArea: true },
    contrastOverlay: { type: ControlType.Boolean, title: "Text Contrast", defaultValue: false },
    intervalSec: { type: ControlType.Number, title: "Interval (s)", min: 1.5, max: 20, step: 0.5 },
    autoplay: { type: ControlType.Boolean, title: "Autoplay" },
    showDots: { type: ControlType.Boolean, title: "Show Dots" },
    dotColor: { type: ControlType.Color, title: "Dot Color" },
    activeDotColor: { type: ControlType.Color, title: "Active Dot" },
    objectFit: {
        type: ControlType.Enum,
        title: "Fit",
        options: ["cover", "contain"],
        optionTitles: ["Cover", "Contain"],
    },
})
`;

const MOBILE_MENU_SOURCE = `import * as React from "react"
import * as ReactDOM from "react-dom"
import { addPropertyControls, ControlType } from "framer"

/**
 * @framerSupportedLayoutWidth auto
 * @framerSupportedLayoutHeight auto
 */
export default function ReaddyMobileMenu(props: {
    linksJson: string
    ctaLabel: string
    ctaHref: string
    iconColor: string
    bgColor: string
    textColor: string
    accentColor: string
    fontFamily: string
    style?: React.CSSProperties
}) {
    const [open, setOpen] = React.useState(false)

    const links = React.useMemo(() => {
        try {
            const parsed = JSON.parse(props.linksJson || "[]")
            return Array.isArray(parsed)
                ? parsed.filter((item) => item && typeof item.label === "string" && typeof item.href === "string")
                : []
        } catch {
            return []
        }
    }, [props.linksJson])

    React.useEffect(() => {
        if (!open) return
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false)
        }
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [open])

    const drawer = open && typeof document !== "undefined"
        ? ReactDOM.createPortal(
            <div
                role="dialog"
                aria-modal="true"
                style={{
                    position: "fixed",
                    inset: 0,
                    zIndex: 9999,
                    backgroundColor: props.bgColor || "#fdf9f6",
                    color: props.textColor || "#2d2725",
                    fontFamily: props.fontFamily || "inherit",
                    display: "flex",
                    flexDirection: "column",
                    padding: "20px 24px 32px",
                    overflowY: "auto",
                }}
            >
                <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 16 }}>
                    <button
                        type="button"
                        aria-label="關閉選單"
                        onClick={() => setOpen(false)}
                        style={{
                            width: 40,
                            height: 40,
                            border: "none",
                            background: "transparent",
                            color: props.textColor || "#2d2725",
                            fontSize: 28,
                            lineHeight: 1,
                            cursor: "pointer",
                        }}
                    >
                        ×
                    </button>
                </div>
                <nav style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
                    {links.map((item, index) => (
                        <a
                            key={item.href + "-" + index}
                            href={item.href}
                            onClick={() => setOpen(false)}
                            style={{
                                display: "block",
                                padding: "12px 4px",
                                color: props.textColor || "#2d2725",
                                textDecoration: "none",
                                fontSize: 16,
                                fontWeight: 500,
                                borderBottom: "1px solid rgba(0, 0, 0, 0.08)",
                            }}
                        >
                            {item.label}
                        </a>
                    ))}
                </nav>
                {props.ctaLabel && props.ctaHref ? (
                    <a
                        href={props.ctaHref}
                        onClick={() => setOpen(false)}
                        style={{
                            marginTop: 24,
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            padding: "12px 24px",
                            borderRadius: 9999,
                            backgroundColor: props.accentColor || "#ac2536",
                            color: "#ffffff",
                            textDecoration: "none",
                            fontSize: 15,
                            fontWeight: 600,
                        }}
                    >
                        {props.ctaLabel}
                    </a>
                ) : null}
            </div>,
            document.body
        )
        : null

    return (
        <>
            <button
                type="button"
                aria-label="開啟選單"
                aria-expanded={open}
                onClick={() => setOpen((prev) => !prev)}
                style={{
                    width: 40,
                    height: 40,
                    padding: 0,
                    border: "none",
                    background: "transparent",
                    color: props.iconColor || "#2d2725",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    ...props.style,
                }}
            >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <line x1="3" y1="6" x2="21" y2="6" />
                    <line x1="3" y1="12" x2="21" y2="12" />
                    <line x1="3" y1="18" x2="21" y2="18" />
                </svg>
            </button>
            {drawer}
        </>
    )
}

ReaddyMobileMenu.defaultProps = {
    linksJson: JSON.stringify([{ label: "主頁", href: "/" }]),
    ctaLabel: "",
    ctaHref: "",
    iconColor: "#2d2725",
    bgColor: "#fdf9f6",
    textColor: "#2d2725",
    accentColor: "#ac2536",
    fontFamily: "Noto Sans TC, sans-serif",
}

addPropertyControls(ReaddyMobileMenu, {
    linksJson: { type: ControlType.String, title: "Links JSON", displayTextArea: true },
    ctaLabel: { type: ControlType.String, title: "CTA Label" },
    ctaHref: { type: ControlType.String, title: "CTA Link" },
    iconColor: { type: ControlType.Color, title: "Icon Color" },
    bgColor: { type: ControlType.Color, title: "Drawer BG" },
    textColor: { type: ControlType.Color, title: "Text Color" },
    accentColor: { type: ControlType.Color, title: "Accent Color" },
    fontFamily: { type: ControlType.String, title: "Font Family" },
})
`;

const NAV_DROPDOWN_SOURCE = `import * as React from "react"
import * as ReactDOM from "react-dom"
import { addPropertyControls, ControlType } from "framer"

/**
 * @framerSupportedLayoutWidth auto
 * @framerSupportedLayoutHeight auto
 */
export default function ReaddyNavDropdown(props: {
    label: string
    itemsJson: string
    textColor: string
    triggerBg: string
    panelBg: string
    panelTextColor: string
    fontFamily: string
    fontSize: number
    fontWeight: number
    borderRadius: number
    style?: React.CSSProperties
}) {
    const [open, setOpen] = React.useState(false)
    const triggerRef = React.useRef<HTMLButtonElement | null>(null)
    const menuRef = React.useRef<HTMLDivElement | null>(null)
    const [box, setBox] = React.useState<{ left: number; top: number; width: number } | null>(null)

    const items = React.useMemo(() => {
        try {
            const parsed = JSON.parse(props.itemsJson || "[]")
            return Array.isArray(parsed)
                ? parsed.filter((item) => item && typeof item.label === "string" && typeof item.href === "string")
                : []
        } catch {
            return []
        }
    }, [props.itemsJson])

    React.useEffect(() => {
        if (!open) return
        const place = () => {
            const rect = triggerRef.current?.getBoundingClientRect()
            if (!rect) return
            setBox({ left: rect.left, top: rect.bottom + 8, width: Math.max(rect.width, 180) })
        }
        place()
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false)
        }
        const onPointer = (event: PointerEvent) => {
            const target = event.target
            if (target instanceof Node && (triggerRef.current?.contains(target) || menuRef.current?.contains(target))) return
            setOpen(false)
        }
        window.addEventListener("keydown", onKey)
        window.addEventListener("pointerdown", onPointer)
        window.addEventListener("resize", place)
        window.addEventListener("scroll", place, true)
        return () => {
            window.removeEventListener("keydown", onKey)
            window.removeEventListener("pointerdown", onPointer)
            window.removeEventListener("resize", place)
            window.removeEventListener("scroll", place, true)
        }
    }, [open])

    const menu = open && box && typeof document !== "undefined"
        ? ReactDOM.createPortal(
            <div
                ref={menuRef}
                role="menu"
                style={{
                    position: "fixed",
                    left: box.left,
                    top: box.top,
                    minWidth: box.width,
                    zIndex: 9999,
                    backgroundColor: props.panelBg || "#161616",
                    color: props.panelTextColor || "#ffffff",
                    fontFamily: props.fontFamily || "inherit",
                    borderRadius: 12,
                    padding: "8px",
                    boxShadow: "0 12px 32px rgba(0, 0, 0, 0.28)",
                    display: "flex",
                    flexDirection: "column",
                }}
            >
                {items.map((item, index) => (
                    <a
                        key={item.href + "-" + index}
                        href={item.href}
                        role="menuitem"
                        onClick={() => setOpen(false)}
                        style={{
                            display: "block",
                            padding: "10px 12px",
                            color: "inherit",
                            textDecoration: "none",
                            fontSize: Math.max(13, Number(props.fontSize) || 15),
                            borderRadius: 8,
                            whiteSpace: "nowrap",
                        }}
                    >
                        {item.label}
                    </a>
                ))}
            </div>,
            document.body
        )
        : null

    return (
        <div style={{ display: "inline-flex", alignItems: "center", height: "100%", ...props.style }}>
            <button
                ref={triggerRef}
                type="button"
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((prev) => !prev)}
                style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    height: "100%",
                    padding: "8px 12px",
                    border: "none",
                    borderRadius: Number(props.borderRadius) || 0,
                    background: props.triggerBg || "transparent",
                    color: props.textColor || "#ffffff",
                    fontFamily: props.fontFamily || "inherit",
                    fontSize: Number(props.fontSize) || 15,
                    fontWeight: Number(props.fontWeight) || 500,
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                }}
            >
                {props.label || "選單"}
                <span aria-hidden="true" style={{ fontSize: 10, lineHeight: 1 }}>▾</span>
            </button>
            {menu}
        </div>
    )
}

ReaddyNavDropdown.defaultProps = {
    label: "選單",
    itemsJson: JSON.stringify([{ label: "子項目", href: "/" }]),
    textColor: "#ffffff",
    triggerBg: "transparent",
    panelBg: "#161616",
    panelTextColor: "#ffffff",
    fontFamily: "Noto Sans TC, sans-serif",
    fontSize: 15,
    fontWeight: 500,
    borderRadius: 0,
}

addPropertyControls(ReaddyNavDropdown, {
    label: { type: ControlType.String, title: "Menu Label" },
    itemsJson: { type: ControlType.String, title: "Menu Items JSON", displayTextArea: true },
    textColor: { type: ControlType.Color, title: "Menu Text" },
    triggerBg: { type: ControlType.Color, title: "Menu Trigger BG" },
    panelBg: { type: ControlType.Color, title: "Menu Panel BG" },
    panelTextColor: { type: ControlType.Color, title: "Menu Panel Text" },
    fontFamily: { type: ControlType.String, title: "Menu Font" },
    fontSize: { type: ControlType.Number, title: "Menu Size", min: 12, max: 28 },
    fontWeight: { type: ControlType.Number, title: "Menu Weight", min: 400, max: 800 },
    borderRadius: { type: ControlType.Number, title: "Menu Radius", min: 0, max: 999 },
})
`;

const SAFE_BLOCK_RENDERER_SNIPPET = `
const SAFE_TAGS = new Set(["div", "span", "p", "h1", "h2", "h3", "h4", "ul", "li", "a", "img"]);
const SAFE_STYLE_KEYS = new Set([
  "display", "flexDirection", "flexWrap", "alignItems", "justifyContent", "gridTemplateColumns",
  "gap", "rowGap", "columnGap", "padding", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "margin", "marginTop", "marginBottom", "backgroundColor", "color", "borderRadius", "border",
  "borderColor", "borderWidth", "borderStyle", "fontSize", "fontWeight", "lineHeight", "letterSpacing",
  "textAlign", "width", "maxWidth", "minWidth", "height", "maxHeight", "minHeight", "objectFit", "opacity",
  "boxShadow", "listStyle",
]);

function safeUrl(raw: any): string | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.trim();
  if (!s) return undefined;
  if (/^(https?:|mailto:|tel:|#)/i.test(s)) return s;
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  return undefined;
}

function sanitizeStyle(raw: any): React.CSSProperties | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, any> = {};
  for (const key of Object.keys(raw)) {
    if (!SAFE_STYLE_KEYS.has(key)) continue;
    const val = raw[key];
    if (typeof val === "string" || typeof val === "number") {
      out[key] = val;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function renderSafeBlock(block: any, key: string): React.ReactNode {
  if (!block || typeof block !== "object") return null;
  const tag = SAFE_TAGS.has(block.tag) ? block.tag : "div";
  const style = sanitizeStyle(block.style);
  if (tag === "img") {
    const src = safeUrl(block.src);
    if (!src) return null;
    return React.createElement("img", {
      key,
      src,
      alt: typeof block.alt === "string" ? block.alt : "",
      style: { maxWidth: "100%", display: "block", ...(style || {}) },
    });
  }
  const props: Record<string, any> = { key, style };
  if (tag === "a") {
    const href = safeUrl(block.href);
    if (href) props.href = href;
  }
  const kids: React.ReactNode[] = [];
  if (typeof block.text === "string" && block.text.length > 0) {
    kids.push(block.text);
  }
  if (Array.isArray(block.children)) {
    block.children.forEach((child: any, i: number) => {
      const rendered = renderSafeBlock(child, String(key) + "-" + i);
      if (rendered !== null) kids.push(rendered);
    });
  }
  return React.createElement(tag, props, ...kids);
}
`;

const READDY_TABS_SOURCE = `import * as React from "react";
import { useState } from "react";
import { addPropertyControls, ControlType } from "framer";
${SAFE_BLOCK_RENDERER_SNIPPET}
/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight any
 * @framerIntrinsicWidth 960
 * @framerIntrinsicHeight 360
 */
export default function ReaddyTabs(props: any) {
  const {
    tabsJson = "[]",
    layout = "horizontal",
    align = "left",
    tabBg = "transparent",
    activeTabBg = "#2d2725",
    tabTextColor = "#5c534e",
    activeTabTextColor = "#ffffff",
    borderColor = "rgba(45, 39, 37, 0.14)",
    panelBg = "transparent",
    fontFamily = "inherit",
    style = {},
  } = props;

  let tabs: any[] = [];
  try {
    const parsed = JSON.parse(tabsJson);
    if (Array.isArray(parsed)) tabs = parsed;
  } catch {}

  const [activeIdx, setActiveIdx] = useState(0);
  if (tabs.length === 0) return null;
  const current = tabs[activeIdx] || tabs[0];
  const isVertical = layout === "vertical";

  return (
    <div
      style={{
        width: "100%",
        fontFamily,
        display: "flex",
        flexDirection: isVertical ? "row" : "column",
        gap: isVertical ? 24 : 20,
        boxSizing: "border-box",
        ...style,
      }}
    >
      <div
        role="tablist"
        aria-orientation={isVertical ? "vertical" : "horizontal"}
        style={{
          display: "flex",
          flexDirection: isVertical ? "column" : "row",
          flexWrap: "wrap",
          justifyContent: !isVertical && align === "center" ? "center" : "flex-start",
          gap: 8,
          flexShrink: 0,
          minWidth: isVertical ? 180 : undefined,
        }}
      >
        {tabs.map((tab: any, idx: number) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={idx}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveIdx(idx)}
              style={{
                appearance: "none",
                cursor: "pointer",
                padding: "10px 18px",
                borderRadius: 9999,
                border: "1px solid " + (isActive ? activeTabBg : borderColor),
                backgroundColor: isActive ? activeTabBg : tabBg,
                color: isActive ? activeTabTextColor : tabTextColor,
                fontFamily: "inherit",
                fontSize: 14,
                fontWeight: isActive ? 600 : 500,
                lineHeight: 1.3,
                textAlign: isVertical ? "left" : "center",
                transition: "all 180ms ease",
                whiteSpace: "nowrap",
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        style={{
          flex: 1,
          minWidth: 0,
          backgroundColor: panelBg,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        {Array.isArray(current?.blocks)
          ? current.blocks.map((block: any, idx: number) => renderSafeBlock(block, "tab-" + activeIdx + "-" + idx))
          : null}
      </div>
    </div>
  );
}

addPropertyControls(ReaddyTabs, {
  tabsJson: { type: ControlType.String, title: "Tabs JSON", defaultValue: "[]" },
  layout: {
    type: ControlType.Enum,
    title: "Layout",
    options: ["horizontal", "vertical"],
    optionTitles: ["Horizontal", "Vertical"],
    defaultValue: "horizontal",
  },
  align: {
    type: ControlType.Enum,
    title: "Tab Align",
    options: ["left", "center"],
    optionTitles: ["Left", "Center"],
    defaultValue: "left",
  },
  tabBg: { type: ControlType.Color, title: "Tab Background", defaultValue: "transparent" },
  activeTabBg: { type: ControlType.Color, title: "Active Tab Background", defaultValue: "#2d2725" },
  tabTextColor: { type: ControlType.Color, title: "Tab Text Color", defaultValue: "#5c534e" },
  activeTabTextColor: { type: ControlType.Color, title: "Active Tab Text", defaultValue: "#ffffff" },
  borderColor: { type: ControlType.Color, title: "Border Color", defaultValue: "rgba(45, 39, 37, 0.14)" },
  panelBg: { type: ControlType.Color, title: "Panel Background", defaultValue: "transparent" },
  fontFamily: { type: ControlType.String, title: "Font Family", defaultValue: "inherit" },
});
`;

const READDY_MARQUEE_SOURCE = `import * as React from "react";
import { useState } from "react";
import { addPropertyControls, ControlType } from "framer";

function safeUrl(raw: any): string | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.trim();
  if (/^(https?:|mailto:|tel:|#)/i.test(s)) return s;
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  return undefined;
}

/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight any-prefer-fixed
 * @framerIntrinsicWidth 1200
 * @framerIntrinsicHeight 88
 */
export default function ReaddyMarquee(props: any) {
  const {
    itemsJson = "[]",
    speedSec = 28,
    gap = 36,
    direction = "left",
    pauseOnHover = true,
    bgColor = "transparent",
    textColor = "#2d2725",
    accentColor = "#7a706b",
    borderColor = "transparent",
    fontFamily = "inherit",
    itemHeight = 40,
    style = {},
  } = props;

  let items: any[] = [];
  try {
    const parsed = JSON.parse(itemsJson);
    if (Array.isArray(parsed)) items = parsed;
  } catch {}

  const [paused, setPaused] = useState(false);
  if (items.length === 0) return null;

  const duration = Math.max(4, Number(speedSec) || 28);
  const animName = direction === "right" ? "readdyMarqueeRight" : "readdyMarqueeLeft";

  const renderGroup = (groupIdx: number) => (
    <div
      key={groupIdx}
      aria-hidden={groupIdx === 1}
      style={{
        display: "flex",
        alignItems: "center",
        flexShrink: 0,
        gap,
        paddingRight: gap,
      }}
    >
      {items.map((item: any, idx: number) => {
        const href = safeUrl(item.href);
        const imgSrc = safeUrl(item.imageSrc);
        const content = (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              whiteSpace: "nowrap",
              color: textColor,
            }}
          >
            {imgSrc ? (
              <img
                src={imgSrc}
                alt={item.text || ""}
                style={{ height: itemHeight, width: "auto", maxWidth: 180, objectFit: "contain", display: "block" }}
              />
            ) : null}
            {item.text ? (
              <span style={{ fontSize: 15, fontWeight: 500, color: textColor }}>{item.text}</span>
            ) : null}
            {item.subtext ? (
              <span style={{ fontSize: 13, color: accentColor }}>{item.subtext}</span>
            ) : null}
          </div>
        );
        if (href) {
          return (
            <a key={idx} href={href} style={{ textDecoration: "none", color: "inherit", flexShrink: 0 }}>
              {content}
            </a>
          );
        }
        return (
          <div key={idx} style={{ flexShrink: 0 }}>
            {content}
          </div>
        );
      })}
    </div>
  );

  return (
    <div
      onMouseEnter={() => pauseOnHover && setPaused(true)}
      onMouseLeave={() => pauseOnHover && setPaused(false)}
      style={{
        width: "100%",
        overflow: "hidden",
        backgroundColor: bgColor,
        borderTop: borderColor !== "transparent" ? "1px solid " + borderColor : undefined,
        borderBottom: borderColor !== "transparent" ? "1px solid " + borderColor : undefined,
        fontFamily,
        padding: "14px 0",
        boxSizing: "border-box",
        ...style,
      }}
    >
      <style>{\`
        @keyframes readdyMarqueeLeft {
          0% { transform: translate3d(0, 0, 0); }
          100% { transform: translate3d(-50%, 0, 0); }
        }
        @keyframes readdyMarqueeRight {
          0% { transform: translate3d(-50%, 0, 0); }
          100% { transform: translate3d(0, 0, 0); }
        }
      \`}</style>
      <div
        style={{
          display: "flex",
          width: "max-content",
          animation: animName + " " + duration + "s linear infinite",
          animationPlayState: paused ? "paused" : "running",
        }}
      >
        {renderGroup(0)}
        {renderGroup(1)}
      </div>
    </div>
  );
}

addPropertyControls(ReaddyMarquee, {
  itemsJson: { type: ControlType.String, title: "Items JSON", defaultValue: "[]" },
  speedSec: { type: ControlType.Number, title: "Speed (sec)", defaultValue: 28, min: 4, max: 120 },
  gap: { type: ControlType.Number, title: "Item Gap", defaultValue: 36, min: 8, max: 120 },
  direction: {
    type: ControlType.Enum,
    title: "Direction",
    options: ["left", "right"],
    optionTitles: ["Left", "Right"],
    defaultValue: "left",
  },
  pauseOnHover: { type: ControlType.Boolean, title: "Pause on Hover", defaultValue: true },
  bgColor: { type: ControlType.Color, title: "Background", defaultValue: "transparent" },
  textColor: { type: ControlType.Color, title: "Text Color", defaultValue: "#2d2725" },
  accentColor: { type: ControlType.Color, title: "Accent Color", defaultValue: "#7a706b" },
  borderColor: { type: ControlType.Color, title: "Border Color", defaultValue: "transparent" },
  fontFamily: { type: ControlType.String, title: "Font Family", defaultValue: "inherit" },
  itemHeight: { type: ControlType.Number, title: "Image Height", defaultValue: 40, min: 16, max: 200 },
});
`;

const READDY_STATE_SWITCH_SOURCE = `import * as React from "react";
import { useState } from "react";
import { addPropertyControls, ControlType } from "framer";
${SAFE_BLOCK_RENDERER_SNIPPET}
/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight any
 * @framerIntrinsicWidth 960
 * @framerIntrinsicHeight 320
 */
export default function ReaddyStateSwitch(props: any) {
  const {
    statesJson = "[]",
    triggerBg = "transparent",
    activeTriggerBg = "#2d2725",
    triggerTextColor = "#5c534e",
    activeTriggerTextColor = "#ffffff",
    borderColor = "rgba(45, 39, 37, 0.14)",
    bgColor = "transparent",
    fontFamily = "inherit",
    style = {},
  } = props;

  let states: any[] = [];
  try {
    const parsed = JSON.parse(statesJson);
    if (Array.isArray(parsed)) states = parsed;
  } catch {}

  const [activeIdx, setActiveIdx] = useState(0);
  if (states.length === 0) return null;
  const current = states[activeIdx] || states[0];
  const hasPortraits = states.every((state) => state.portrait?.src && state.thumbnailSrc);
  const content = Array.isArray(current?.blocks)
    ? current.blocks.map((block: any, idx: number) => renderSafeBlock(block, "st-" + activeIdx + "-" + idx))
    : null;

  if (hasPortraits) {
    const portrait = current.portrait;
    return (
      <div style={{ width: "100%", backgroundColor: bgColor, fontFamily, ...style, containerType: "inline-size" }}>
        <style>{".readdy-case-switcher{display:grid;grid-template-columns:minmax(0,42fr) minmax(0,58fr);gap:clamp(20px,5cqw,56px);align-items:start}@container(max-width:600px){.readdy-case-switcher{grid-template-columns:minmax(0,1fr)}}"}</style>
        <div className="readdy-case-switcher">
          <div>
            <figure style={{ margin: 0, position: "relative", overflow: "hidden", aspectRatio: portrait.aspectRatio }}>
              <img src={portrait.src} alt={portrait.alt || current.label} style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
              <figcaption style={{ position: "absolute", inset: "auto 0 0", padding: "32px 6% 6%", background: "linear-gradient(transparent, " + (bgColor === "transparent" ? "#fff" : bgColor) + ")", color: triggerTextColor }}>
                <strong style={{ display: "block", fontSize: 20 }}>{current.label}</strong>
                {portrait.caption && <span style={{ display: "block", marginTop: 4, fontSize: 12 }}>{portrait.caption}</span>}
              </figcaption>
            </figure>
            <div role="group" aria-label="Case thumbnails" style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 16 }}>
              {states.map((state, index) => (
                <button key={index} type="button" aria-label={state.label} aria-pressed={index === activeIdx} onClick={() => setActiveIdx(index)}
                  style={{ width: 48, height: 48, padding: 0, border: 0, background: "transparent", cursor: "pointer", opacity: index === activeIdx ? 1 : 0.55 }}>
                  <img src={state.thumbnailSrc} alt="" style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
                </button>
              ))}
            </div>
          </div>
          <div>
            <div aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 16 }}>{content}</div>
            <div role="group" aria-label="Cases" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 24 }}>
              {states.map((state, index) => (
                <button key={index} type="button" aria-pressed={index === activeIdx} onClick={() => setActiveIdx(index)}
                  style={{ border: 0, padding: "8px 16px", font: "inherit", fontSize: 12, textTransform: "uppercase", cursor: "pointer", backgroundColor: index === activeIdx ? activeTriggerBg : triggerBg, color: index === activeIdx ? activeTriggerTextColor : triggerTextColor }}>
                  {state.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        width: "100%",
        backgroundColor: bgColor,
        fontFamily,
        display: "flex",
        flexDirection: "column",
        gap: 18,
        boxSizing: "border-box",
        ...style,
      }}
    >
      <div
        role="group"
        style={{
          display: "inline-flex",
          flexWrap: "wrap",
          alignItems: "center",
          alignSelf: "flex-start",
          gap: 6,
          padding: 4,
          borderRadius: 9999,
          border: "1px solid " + borderColor,
        }}
      >
        {states.map((st: any, idx: number) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={idx}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveIdx(idx)}
              style={{
                appearance: "none",
                cursor: "pointer",
                padding: "8px 16px",
                borderRadius: 9999,
                border: "none",
                backgroundColor: isActive ? activeTriggerBg : triggerBg,
                color: isActive ? activeTriggerTextColor : triggerTextColor,
                fontFamily: "inherit",
                fontSize: 14,
                fontWeight: isActive ? 600 : 500,
                lineHeight: 1.3,
                transition: "all 180ms ease",
                whiteSpace: "nowrap",
              }}
            >
              {st.label}
            </button>
          );
        })}
      </div>
      <div
        style={{
          width: "100%",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        {content}
      </div>
    </div>
  );
}

addPropertyControls(ReaddyStateSwitch, {
  statesJson: { type: ControlType.String, title: "States JSON", defaultValue: "[]" },
  triggerBg: { type: ControlType.Color, title: "Trigger Background", defaultValue: "transparent" },
  activeTriggerBg: { type: ControlType.Color, title: "Active Trigger Background", defaultValue: "#2d2725" },
  triggerTextColor: { type: ControlType.Color, title: "Trigger Text Color", defaultValue: "#5c534e" },
  activeTriggerTextColor: { type: ControlType.Color, title: "Active Trigger Text", defaultValue: "#ffffff" },
  borderColor: { type: ControlType.Color, title: "Border Color", defaultValue: "rgba(45, 39, 37, 0.14)" },
  bgColor: { type: ControlType.Color, title: "Background", defaultValue: "transparent" },
  fontFamily: { type: ControlType.String, title: "Font Family", defaultValue: "inherit" },
});
`;

const READDY_FORM_SOURCE = `import * as React from "react";
import { useState } from "react";
import { addPropertyControls, ControlType } from "framer";

/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight any
 * @framerIntrinsicWidth 640
 * @framerIntrinsicHeight 480
 */
export default function ReaddyForm(props: any) {
  const {
    fieldsJson = "[]",
    columns = 1,
    submitLabel = "送出表單",
    successMessage = "感謝您的提交，我們會盡快與您聯絡。",
    actionUrl = "",
    mailtoEmail = "",
    bgColor = "transparent",
    inputBgColor = "#ffffff",
    textColor = "#2d2725",
    labelColor = "#5c534e",
    borderColor = "rgba(45, 39, 37, 0.18)",
    buttonBgColor = "#2d2725",
    buttonTextColor = "#ffffff",
    borderRadius = 8,
    fontFamily = "inherit",
    style = {},
  } = props;

  let fields: any[] = [];
  try {
    const parsed = JSON.parse(fieldsJson);
    if (Array.isArray(parsed)) fields = parsed;
  } catch {}

  const [values, setValues] = useState<Record<string, any>>({});
  const [errorMsg, setErrorMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const isTwoCol = Number(columns) === 2;
  const radius = Math.max(0, Number(borderRadius) || 8);

  const updateField = (name: string, val: any) => {
    setValues((prev) => ({ ...prev, [name]: val }));
    if (errorMsg) setErrorMsg("");
  };

  const resetForm = () => {
    setValues({});
    setErrorMsg("");
    setSubmitted(false);
  };

  const handleSubmit = async (e: any) => {
    e.preventDefault();
    if (submitting) return;

    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      if (!f || !f.name) continue;
      const val = values[f.name];
      if (f.required) {
        if (f.type === "checkbox") {
          if (val !== true) {
            setErrorMsg("請勾選必填項目：" + (f.label || f.name));
            return;
          }
        } else if (typeof val !== "string" || val.trim().length === 0) {
          setErrorMsg("請填寫必填欄位：" + (f.label || f.placeholder || f.name));
          return;
        }
      }
      if (f.type === "email" && typeof val === "string" && val.trim().length > 0) {
        if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(val.trim())) {
          setErrorMsg("請輸入有效的電子郵件地址");
          return;
        }
      }
    }

    const payload: Record<string, any> = {};
    fields.forEach((f: any) => {
      if (f && f.name) {
        payload[f.name] = f.type === "checkbox" ? Boolean(values[f.name]) : String(values[f.name] || "").trim();
      }
    });

    const trimmedAction = typeof actionUrl === "string" ? actionUrl.trim() : "";
    if (/^https?:\\/\\//i.test(trimmedAction)) {
      setSubmitting(true);
      setErrorMsg("");
      try {
        const res = await fetch(trimmedAction, {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          setErrorMsg("提交失敗（HTTP " + res.status + "），請稍後再試。");
          setSubmitting(false);
          return;
        }
        setSubmitting(false);
        setSubmitted(true);
        return;
      } catch {
        setErrorMsg("網路連線異常，無法送出表單。");
        setSubmitting(false);
        return;
      }
    }

    const trimmedMailto = typeof mailtoEmail === "string" ? mailtoEmail.trim() : "";
    if (trimmedMailto.indexOf("@") > 0 && typeof window !== "undefined") {
      const lines = fields.map((f: any) => {
        const key = f.label || f.name;
        const val = f.type === "checkbox" ? (values[f.name] ? "Yes" : "No") : String(values[f.name] || "");
        return key + ": " + val;
      });
      const mailtoHref =
        "mailto:" +
        encodeURIComponent(trimmedMailto) +
        "?subject=" +
        encodeURIComponent("網站表單提交") +
        "&body=" +
        encodeURIComponent(lines.join("\\n"));
      window.location.href = mailtoHref;
    }

    setSubmitted(true);
  };

  const baseInputStyle = {
    width: "100%",
    boxSizing: "border-box",
    backgroundColor: inputBgColor,
    color: textColor,
    border: "1px solid " + borderColor,
    borderRadius: radius,
    padding: "10px 14px",
    fontSize: 14,
    lineHeight: 1.45,
    fontFamily: "inherit",
    outline: "none",
  };

  if (submitted) {
    return (
      <div
        style={{
          width: "100%",
          backgroundColor: bgColor,
          fontFamily,
          padding: 24,
          borderRadius: radius,
          border: "1px solid " + borderColor,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: 14,
          ...style,
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 600, color: textColor, lineHeight: 1.5 }}>
          {successMessage}
        </div>
        <button
          type="button"
          onClick={resetForm}
          style={{
            appearance: "none",
            cursor: "pointer",
            padding: "9px 18px",
            borderRadius: radius,
            border: "1px solid " + borderColor,
            backgroundColor: "transparent",
            color: textColor,
            fontSize: 14,
            fontWeight: 500,
            fontFamily: "inherit",
          }}
        >
          重新填寫 / Submit another
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      style={{
        width: "100%",
        backgroundColor: bgColor,
        fontFamily,
        containerType: "inline-size",
        boxSizing: "border-box",
        ...style,
      }}
    >
      <style>{\`
        .readdy-form-grid {
          display: grid;
          grid-template-columns: \${isTwoCol ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 1fr)"};
          gap: 16px;
        }
        @container (max-width: 520px) {
          .readdy-form-grid {
            grid-template-columns: minmax(0, 1fr);
          }
          .readdy-form-field {
            grid-column: 1 / -1 !important;
          }
        }
      \`}</style>
      <div className="readdy-form-grid">
        {fields.map((field: any, idx: number) => {
          if (!field || !field.name) return null;
          const val = values[field.name];
          const fullWidth =
            !isTwoCol ||
            field.span === 2 ||
            field.type === "textarea" ||
            field.type === "checkbox" ||
            field.type === "radio";

          if (field.type === "checkbox") {
            return (
              <label
                key={field.name + "-" + idx}
                className="readdy-form-field"
                style={{
                  gridColumn: fullWidth ? "1 / -1" : undefined,
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  cursor: "pointer",
                  fontSize: 14,
                  color: textColor,
                }}
              >
                <input
                  type="checkbox"
                  checked={Boolean(val)}
                  onChange={(e) => updateField(field.name, e.target.checked)}
                  style={{ width: 16, height: 16, accentColor: buttonBgColor, cursor: "pointer" }}
                />
                <span>
                  {field.label || field.placeholder || field.name}
                  {field.required ? <span style={{ color: "#c92a2a" }}> *</span> : null}
                </span>
              </label>
            );
          }

          return (
            <div
              key={field.name + "-" + idx}
              className="readdy-form-field"
              style={{
                gridColumn: fullWidth ? "1 / -1" : undefined,
                display: "flex",
                flexDirection: "column",
                gap: 6,
                minWidth: 0,
              }}
            >
              {field.label ? (
                <label style={{ fontSize: 13, fontWeight: 500, color: labelColor }}>
                  {field.label}
                  {field.required ? <span style={{ color: "#c92a2a" }}> *</span> : null}
                </label>
              ) : null}

              {field.type === "textarea" ? (
                <textarea
                  rows={field.rows || 4}
                  placeholder={field.placeholder || ""}
                  value={typeof val === "string" ? val : ""}
                  onChange={(e) => updateField(field.name, e.target.value)}
                  style={{ ...baseInputStyle, resize: "vertical", minHeight: 96 }}
                />
              ) : field.type === "select" ? (
                <select
                  value={typeof val === "string" ? val : ""}
                  onChange={(e) => updateField(field.name, e.target.value)}
                  style={baseInputStyle}
                >
                  <option value="">{field.placeholder || "請選擇"}</option>
                  {(Array.isArray(field.options) ? field.options : []).map((opt: any, optIdx: number) => (
                    <option key={optIdx} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : field.type === "radio" ? (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 14, paddingTop: 2 }}>
                  {(Array.isArray(field.options) ? field.options : []).map((opt: any, optIdx: number) => (
                    <label
                      key={optIdx}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        cursor: "pointer",
                        fontSize: 14,
                        color: textColor,
                      }}
                    >
                      <input
                        type="radio"
                        name={field.name}
                        value={opt}
                        checked={val === opt}
                        onChange={(e) => updateField(field.name, e.target.value)}
                        style={{ accentColor: buttonBgColor, cursor: "pointer" }}
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <input
                  type={field.type || "text"}
                  placeholder={field.placeholder || ""}
                  value={typeof val === "string" ? val : ""}
                  onChange={(e) => updateField(field.name, e.target.value)}
                  style={baseInputStyle}
                />
              )}
            </div>
          );
        })}

        {errorMsg ? (
          <div
            role="alert"
            style={{
              gridColumn: "1 / -1",
              fontSize: 13,
              color: "#c92a2a",
              lineHeight: 1.4,
            }}
          >
            {errorMsg}
          </div>
        ) : null}

        <div style={{ gridColumn: "1 / -1", paddingTop: 4 }}>
          <button
            type="submit"
            disabled={submitting}
            style={{
              appearance: "none",
              cursor: submitting ? "wait" : "pointer",
              padding: "12px 24px",
              borderRadius: radius,
              border: "none",
              backgroundColor: buttonBgColor,
              color: buttonTextColor,
              fontSize: 15,
              fontWeight: 600,
              fontFamily: "inherit",
              opacity: submitting ? 0.72 : 1,
              transition: "opacity 160ms ease",
            }}
          >
            {submitting ? "送出中..." : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}

addPropertyControls(ReaddyForm, {
  fieldsJson: { type: ControlType.String, title: "Fields JSON", defaultValue: "[]" },
  columns: { type: ControlType.Number, title: "Columns", defaultValue: 1, min: 1, max: 2, step: 1 },
  submitLabel: { type: ControlType.String, title: "Submit Label", defaultValue: "送出表單" },
  successMessage: { type: ControlType.String, title: "Success Message", defaultValue: "感謝您的提交，我們會盡快與您聯絡。" },
  actionUrl: { type: ControlType.String, title: "Webhook / Action URL", defaultValue: "" },
  mailtoEmail: { type: ControlType.String, title: "Recipient Email", defaultValue: "" },
  bgColor: { type: ControlType.Color, title: "Background", defaultValue: "transparent" },
  inputBgColor: { type: ControlType.Color, title: "Input Background", defaultValue: "#ffffff" },
  textColor: { type: ControlType.Color, title: "Text Color", defaultValue: "#2d2725" },
  labelColor: { type: ControlType.Color, title: "Label Color", defaultValue: "#5c534e" },
  borderColor: { type: ControlType.Color, title: "Border Color", defaultValue: "rgba(45, 39, 37, 0.18)" },
  buttonBgColor: { type: ControlType.Color, title: "Button Background", defaultValue: "#2d2725" },
  buttonTextColor: { type: ControlType.Color, title: "Button Text Color", defaultValue: "#ffffff" },
  borderRadius: { type: ControlType.Number, title: "Border Radius", defaultValue: 8, min: 0, max: 32 },
  fontFamily: { type: ControlType.String, title: "Font Family", defaultValue: "inherit" },
});
`;

const READDY_CARD_SLIDER_SOURCE = `import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { addPropertyControls, ControlType } from "framer";
${SAFE_BLOCK_RENDERER_SNIPPET}
/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight any
 * @framerIntrinsicWidth 1280
 * @framerIntrinsicHeight 520
 */
export default function ReaddyCardSlider(props: any) {
  const {
    cardsJson = "[]",
    cardWidth = 340,
    cardHeight = 420,
    gap = 20,
    borderRadius = 16,
    showArrows = true,
    arrowBg = "rgba(255, 255, 255, 0.08)",
    arrowColor = "#ffffff",
    arrowBorderColor = "rgba(255, 255, 255, 0.16)",
    accentColor = "#c83846",
    fontFamily = "inherit",
    style = {},
  } = props;

  let cards: any[] = [];
  try {
    const parsed = JSON.parse(cardsJson);
    if (Array.isArray(parsed)) cards = parsed;
  } catch {}

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(true);

  const cardW = Math.max(200, Number(cardWidth) || 340);
  const cardH = Math.max(200, Number(cardHeight) || 420);
  const gapPx = Math.max(8, Number(gap) || 20);
  const radiusPx = Math.max(0, Number(borderRadius) || 16);

  const syncArrows = () => {
    const el = trackRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    syncArrows();
    if (typeof window === "undefined") return;
    window.addEventListener("resize", syncArrows);
    return () => window.removeEventListener("resize", syncArrows);
  }, [cards.length, cardW, gapPx]);

  const scrollByStep = (dir: number) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * (cardW + gapPx), behavior: "smooth" });
  };

  if (cards.length === 0) return null;

  return (
    <div
      style={{
        width: "100%",
        fontFamily,
        display: "flex",
        flexDirection: "column",
        gap: 16,
        boxSizing: "border-box",
        ...style,
      }}
    >
      <style>{\`
        .readdy-card-slider-track::-webkit-scrollbar {
          display: none;
        }
      \`}</style>

      {showArrows ? (
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <button
            type="button"
            aria-label="Previous"
            disabled={!canLeft}
            onClick={() => scrollByStep(-1)}
            style={{
              appearance: "none",
              width: 40,
              height: 40,
              borderRadius: 9999,
              border: "1px solid " + arrowBorderColor,
              backgroundColor: arrowBg,
              color: arrowColor,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: canLeft ? "pointer" : "default",
              opacity: canLeft ? 1 : 0.38,
              fontSize: 16,
              fontFamily: "inherit",
              transition: "opacity 160ms ease",
            }}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Next"
            disabled={!canRight}
            onClick={() => scrollByStep(1)}
            style={{
              appearance: "none",
              width: 40,
              height: 40,
              borderRadius: 9999,
              border: "1px solid " + arrowBorderColor,
              backgroundColor: arrowBg,
              color: arrowColor,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: canRight ? "pointer" : "default",
              opacity: canRight ? 1 : 0.38,
              fontSize: 16,
              fontFamily: "inherit",
              transition: "opacity 160ms ease",
            }}
          >
            ›
          </button>
        </div>
      ) : null}

      <div
        ref={trackRef}
        className="readdy-card-slider-track"
        onScroll={syncArrows}
        style={{
          display: "flex",
          flexDirection: "row",
          gap: gapPx,
          overflowX: "auto",
          scrollSnapType: "x proximity",
          scrollbarWidth: "none",
          paddingBottom: 4,
        }}
      >
        {cards.map((card: any, idx: number) => {
          const href = safeUrl(card?.href);
          const imgSrc = safeUrl(card?.imageSrc);
          const isCta = card?.kind === "cta" || (!imgSrc && !Array.isArray(card?.blocks) && (card?.title || card?.ctaLabel));
          const cardBg = card?.cardBg || "#1a1514";
          const borderCol = card?.borderColor || "rgba(255, 255, 255, 0.14)";
          const txtCol = card?.textColor || "#ffffff";
          const mutedCol = card?.mutedColor || "rgba(255, 255, 255, 0.72)";
          const cardAccent = card?.accentColor || accentColor;

          let inner: React.ReactNode;
          if (Array.isArray(card?.blocks) && card.blocks.length > 0 && !imgSrc && !isCta) {
            inner = (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  backgroundColor: cardBg,
                  border: "1px solid " + borderCol,
                  borderRadius: radiusPx,
                  padding: 20,
                  boxSizing: "border-box",
                  overflow: "hidden",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                {card.blocks.map((b: any, bi: number) => renderSafeBlock(b, "cs-" + idx + "-" + bi))}
              </div>
            );
          } else if (isCta) {
            inner = (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  backgroundColor: cardBg,
                  border: "1px solid " + borderCol,
                  borderRadius: radiusPx,
                  padding: 28,
                  boxSizing: "border-box",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: "center",
                  gap: 14,
                }}
              >
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 9999,
                    backgroundColor: cardAccent,
                    color: "#ffffff",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 18,
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  ↗
                </div>
                {card?.title ? (
                  <div style={{ fontSize: 19, fontWeight: 600, color: txtCol, lineHeight: 1.4 }}>
                    {card.title}
                  </div>
                ) : null}
                {card?.subtitle ? (
                  <div style={{ fontSize: 13, color: mutedCol, lineHeight: 1.5 }}>
                    {card.subtitle}
                  </div>
                ) : null}
                {card?.ctaLabel ? (
                  <div style={{ fontSize: 13, fontWeight: 500, color: mutedCol }}>
                    {card.ctaLabel}
                  </div>
                ) : null}
              </div>
            );
          } else {
            inner = (
              <div
                style={{
                  position: "relative",
                  width: "100%",
                  height: "100%",
                  borderRadius: radiusPx,
                  overflow: "hidden",
                  backgroundColor: "#1a1514",
                }}
              >
                {imgSrc ? (
                  <img
                    src={imgSrc}
                    alt={card?.title || ""}
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      display: "block",
                    }}
                  />
                ) : null}
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    background: "linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.18) 45%, rgba(0,0,0,0.82) 100%)",
                  }}
                />
                <div
                  style={{
                    position: "relative",
                    zIndex: 1,
                    width: "100%",
                    height: "100%",
                    padding: 18,
                    boxSizing: "border-box",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    {card?.badgeLeft ? (
                      <span
                        style={{
                          padding: "4px 10px",
                          borderRadius: 9999,
                          backgroundColor: "rgba(255, 255, 255, 0.9)",
                          color: "#2d2725",
                          fontSize: 12,
                          fontWeight: 600,
                          lineHeight: 1.3,
                        }}
                      >
                        {card.badgeLeft}
                      </span>
                    ) : <span />}
                    {card?.badgeRight ? (
                      <span
                        style={{
                          padding: "4px 10px",
                          borderRadius: 9999,
                          backgroundColor: card?.badgeRightBg || cardAccent,
                          color: "#ffffff",
                          fontSize: 12,
                          fontWeight: 600,
                          lineHeight: 1.3,
                        }}
                      >
                        {card.badgeRight}
                      </span>
                    ) : null}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {card?.title ? (
                      <div style={{ fontSize: 17, fontWeight: 600, color: "#ffffff", lineHeight: 1.35 }}>
                        {card.title}
                      </div>
                    ) : null}
                    {card?.subtitle ? (
                      <div style={{ fontSize: 13, color: "rgba(255, 255, 255, 0.78)", lineHeight: 1.4 }}>
                        {card.subtitle}
                      </div>
                    ) : null}
                    {card?.ctaLabel ? (
                      <div style={{ fontSize: 12, color: "rgba(255, 255, 255, 0.85)", fontWeight: 500 }}>
                        {card.ctaLabel}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          }

          const wrapStyle: React.CSSProperties = {
            flex: "0 0 auto",
            width: cardW,
            height: cardH,
            scrollSnapAlign: "start",
            textDecoration: "none",
            color: "inherit",
            display: "block",
          };

          if (href) {
            return (
              <a key={idx} href={href} style={wrapStyle}>
                {inner}
              </a>
            );
          }
          return (
            <div key={idx} style={wrapStyle}>
              {inner}
            </div>
          );
        })}
      </div>
    </div>
  );
}

addPropertyControls(ReaddyCardSlider, {
  cardsJson: { type: ControlType.String, title: "Cards JSON", defaultValue: "[]" },
  cardWidth: { type: ControlType.Number, title: "Card Width", defaultValue: 340, min: 180, max: 640 },
  cardHeight: { type: ControlType.Number, title: "Card Height", defaultValue: 420, min: 180, max: 720 },
  gap: { type: ControlType.Number, title: "Item Gap", defaultValue: 20, min: 8, max: 80 },
  borderRadius: { type: ControlType.Number, title: "Border Radius", defaultValue: 16, min: 0, max: 40 },
  showArrows: { type: ControlType.Boolean, title: "Show Arrows", defaultValue: true },
  arrowBg: { type: ControlType.Color, title: "Arrow Background", defaultValue: "rgba(255, 255, 255, 0.08)" },
  arrowColor: { type: ControlType.Color, title: "Arrow Color", defaultValue: "#ffffff" },
  arrowBorderColor: { type: ControlType.Color, title: "Arrow Border", defaultValue: "rgba(255, 255, 255, 0.16)" },
  accentColor: { type: ControlType.Color, title: "Accent Color", defaultValue: "#c83846" },
  fontFamily: { type: ControlType.String, title: "Font Family", defaultValue: "inherit" },
});
`;

const READDY_EMBED_SOURCE = `import * as React from "react";
import { addPropertyControls, ControlType } from "framer";

function safeEmbedUrl(raw: any): string | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.trim();
  return /^https:\\/\\//i.test(s) ? s : undefined;
}

/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight any-prefer-fixed
 * @framerIntrinsicWidth 600
 * @framerIntrinsicHeight 420
 */
export default function ReaddyEmbed(props: any) {
  const {
    src = "",
    title = "Google Maps",
    borderRadius = 16,
    borderColor = "rgba(45, 39, 37, 0.12)",
    bgColor = "#f5f0eb",
    style = {},
  } = props;

  const safeSrc = safeEmbedUrl(src);
  const radius = Math.max(0, Number(borderRadius) || 0);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        minHeight: 240,
        borderRadius: radius,
        border: borderColor && borderColor !== "transparent" ? "1px solid " + borderColor : undefined,
        backgroundColor: bgColor,
        overflow: "hidden",
        boxSizing: "border-box",
        ...style,
      }}
    >
      {safeSrc ? (
        <iframe
          src={safeSrc}
          title={title || "Embedded Media"}
          loading="lazy"
          allowFullScreen
          referrerPolicy="no-referrer-when-downgrade"
          style={{
            width: "100%",
            height: "100%",
            minHeight: 240,
            border: 0,
            display: "block",
          }}
        />
      ) : (
        <div
          style={{
            width: "100%",
            height: "100%",
            minHeight: 240,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 13,
            color: "#7a706b",
          }}
        >
          {title || "Interactive Embed"}
        </div>
      )}
    </div>
  );
}

addPropertyControls(ReaddyEmbed, {
  src: { type: ControlType.String, title: "Embed URL", defaultValue: "" },
  title: { type: ControlType.String, title: "Title", defaultValue: "Google Maps" },
  borderRadius: { type: ControlType.Number, title: "Border Radius", defaultValue: 16, min: 0, max: 48 },
  borderColor: { type: ControlType.Color, title: "Border Color", defaultValue: "rgba(45, 39, 37, 0.12)" },
  bgColor: { type: ControlType.Color, title: "Background", defaultValue: "#f5f0eb" },
});
`;

const DEFAULT_NAVBAR_PRESET: NavbarWidgetSpec = {
  kind: "navbar",
  locale: "default",
  brandName: "Brand",
  brandHref: "/",
  items: [
    { label: "主頁", href: "/" },
    { label: "服務", href: "/services", children: [{ label: "核心服務", href: "/services" }] },
    { label: "聯絡我們", href: "/contact" },
  ],
  ctaLabel: "立即諮詢",
  ctaHref: "/contact",
  langLinks: [],
  showTopBar: true,
  showDropdowns: true,
  showMobileMenu: true,
  showCta: true,
  showLangSwitcher: false,
  layoutStyle: "split",
  positionMode: "fixed",
  mobileBreakpoint: 1024,
  height: 76,
  maxWidth: 1280,
  paddingX: 24,
  navGap: 24,
  bgColor: "rgba(255, 255, 255, 0.94)",
  textColor: "#1f1b18",
  accentColor: "#b37900",
  borderColor: "rgba(0, 0, 0, 0.08)",
  shadow: "none",
  scrolledShadow: "0 6px 24px rgba(0, 0, 0, 0.08)",
  backdropBlur: 12,
  fontFamily: "Noto Sans TC, sans-serif",
  brandFontFamily: "Noto Serif HK, serif",
  fontSize: 15,
  fontWeight: 500,
  ctaBgColor: "#b37900",
  ctaTextColor: "#ffffff",
  ctaBorderRadius: 999,
  dropdownBg: "#161616",
  dropdownTextColor: "#ffffff",
  dropdownRadius: 12,
  dropdownShadow: "0 12px 32px rgba(0, 0, 0, 0.28)",
  drawerBg: "#fdf9f6",
  drawerTextColor: "#2d2725",
  customCss: "",
};

const DEFAULT_FOOTER_PRESET: FooterWidgetSpec = {
  kind: "footer",
  locale: "default",
  brandName: "Brand",
  brandHref: "/",
  tagline: "",
  contactTitle: "",
  contactLines: [],
  quickTitle: "",
  quickLinks: [],
  columns: [],
  buttons: [],
  copyright: "",
  company: "",
  legalLinks: [],
  showBrand: true,
  showContact: true,
  showColumns: true,
  showCta: true,
  showBottomBar: true,
  bgColor: "#101620",
  textColor: "#f8f4ee",
  mutedTextColor: "rgba(248, 244, 238, 0.72)",
  headingColor: "#ffffff",
  accentColor: "#b37900",
  borderColor: "rgba(255, 255, 255, 0.12)",
  ctaBgColor: "#b37900",
  ctaTextColor: "#ffffff",
  fontFamily: "Noto Sans TC, sans-serif",
  headingFontFamily: "Noto Serif HK, serif",
  fontSize: 14,
  maxWidth: 1280,
  paddingY: 56,
  paddingX: 24,
  columnGap: 32,
  customCss: "",
};

function buildNavbarPresetsMap(presetsByLocale?: Record<string, NavbarWidgetSpec>): Record<string, NavbarWidgetSpec> {
  const result: Record<string, NavbarWidgetSpec> = {};
  if (presetsByLocale && typeof presetsByLocale === "object") {
    for (const [rawLocale, spec] of Object.entries(presetsByLocale)) {
      if (!spec || typeof spec !== "object") continue;
      const key = normalizeChromeLocale(rawLocale);
      result[key] = { ...DEFAULT_NAVBAR_PRESET, ...spec, kind: "navbar", locale: key };
    }
  }
  const fallback = result.default || result.zh || Object.values(result)[0] || DEFAULT_NAVBAR_PRESET;
  result.default = { ...DEFAULT_NAVBAR_PRESET, ...fallback, kind: "navbar", locale: "default" };
  return result;
}

function buildFooterPresetsMap(presetsByLocale?: Record<string, FooterWidgetSpec>): Record<string, FooterWidgetSpec> {
  const result: Record<string, FooterWidgetSpec> = {};
  if (presetsByLocale && typeof presetsByLocale === "object") {
    for (const [rawLocale, spec] of Object.entries(presetsByLocale)) {
      if (!spec || typeof spec !== "object") continue;
      const key = normalizeChromeLocale(rawLocale);
      result[key] = { ...DEFAULT_FOOTER_PRESET, ...spec, kind: "footer", locale: key };
    }
  }
  const fallback = result.default || result.zh || Object.values(result)[0] || DEFAULT_FOOTER_PRESET;
  result.default = { ...DEFAULT_FOOTER_PRESET, ...fallback, kind: "footer", locale: "default" };
  return result;
}

const CHROME_TREE_RENDERER_SNIPPET = `
const ALLOWED_HTML_TAGS = new Set([
    "div", "span", "p", "a", "button", "nav", "ul", "ol", "li", "img", "hr",
    "small", "strong", "em", "b", "i", "h1", "h2", "h3", "h4", "h5", "h6", "br",
])
const ALLOWED_SVG_TAGS = new Set([
    "svg", "g", "path", "circle", "rect", "line", "polyline", "polygon",
    "ellipse", "defs", "linearGradient", "radialGradient", "stop", "clipPath", "text", "tspan",
])
const ALLOWED_STYLE_KEYS = new Set([
    "display", "flexDirection", "flexWrap", "alignItems", "justifyContent", "alignSelf",
    "flex", "flexGrow", "flexShrink", "flexBasis",
    "gap", "rowGap", "columnGap", "gridTemplateColumns", "gridColumn", "gridRow",
    "width", "minWidth", "maxWidth", "height", "minHeight", "maxHeight",
    "padding", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "margin", "marginTop", "marginRight", "marginBottom", "marginLeft",
    "position", "top", "right", "bottom", "left", "zIndex",
    "overflow", "overflowX", "overflowY", "boxSizing",
    "background", "backgroundColor", "backgroundImage", "backgroundSize", "backgroundPosition", "backgroundRepeat",
    "color", "border", "borderTop", "borderRight", "borderBottom", "borderLeft", "borderRadius",
    "boxShadow", "backdropFilter", "WebkitBackdropFilter", "opacity",
    "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing",
    "textAlign", "textDecoration", "textTransform", "whiteSpace", "wordBreak",
    "objectFit", "objectPosition", "verticalAlign", "listStyle", "cursor", "transition", "transform",
])
const SVG_ATTR_MAP: Record<string, string> = {
    viewBox: "viewBox", viewbox: "viewBox",
    width: "width", height: "height",
    fill: "fill", stroke: "stroke",
    strokeWidth: "strokeWidth", "stroke-width": "strokeWidth",
    strokeLinecap: "strokeLinecap", "stroke-linecap": "strokeLinecap",
    strokeLinejoin: "strokeLinejoin", "stroke-linejoin": "strokeLinejoin",
    strokeDasharray: "strokeDasharray", "stroke-dasharray": "strokeDasharray",
    strokeDashoffset: "strokeDashoffset", "stroke-dashoffset": "strokeDashoffset",
    strokeOpacity: "strokeOpacity", "stroke-opacity": "strokeOpacity",
    fillOpacity: "fillOpacity", "fill-opacity": "fillOpacity",
    fillRule: "fillRule", "fill-rule": "fillRule",
    clipRule: "clipRule", "clip-rule": "clipRule",
    opacity: "opacity", d: "d", cx: "cx", cy: "cy", r: "r", rx: "rx", ry: "ry",
    x: "x", y: "y", x1: "x1", y1: "y1", x2: "x2", y2: "y2",
    points: "points", transform: "transform", offset: "offset",
    stopColor: "stopColor", "stop-color": "stopColor",
    stopOpacity: "stopOpacity", "stop-opacity": "stopOpacity",
    gradientUnits: "gradientUnits",
    id: "id", clipPath: "clipPath", "clip-path": "clipPath", xmlns: "xmlns",
}
const NAVBAR_ROLE_CLASS_MAP: Record<string, string> = {
    topbar: "readdy-navbar-topbar",
    brand: "readdy-navbar-brand",
    nav: "readdy-navbar-nav",
    "nav-link": "readdy-navbar-link",
    "dropdown-trigger": "readdy-navbar-dropdown-trigger",
    cta: "readdy-navbar-cta",
    "lang-switcher": "readdy-navbar-lang",
    "mobile-trigger": "readdy-navbar-mobile-trigger",
}
const FOOTER_ROLE_CLASS_MAP: Record<string, string> = {
    brand: "readdy-footer-brand",
    columns: "readdy-footer-columns",
    contact: "readdy-footer-contact",
    cta: "readdy-footer-cta",
    "bottom-bar": "readdy-footer-bottom",
}

function readableNavText(color: string, fallback: string): string {
    const hex = color.trim().match(/^#([\\da-f]{3}|[\\da-f]{6})$/i)?.[1]
    const rgb = color.trim().match(/^rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)/i)
    const channels = hex
        ? (hex.length === 3 ? Array.from(hex, (digit) => digit + digit) : hex.match(/../g) || []).map((pair) => parseInt(pair, 16))
        : rgb?.slice(1, 4).map(Number)
    if (!channels) return fallback
    const linear = channels.map((channel) => {
        const s = channel / 255
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722 > 0.179 ? "#111111" : "#ffffff"
}

function safeChromeUrl(raw: any): string | undefined {
    if (typeof raw !== "string") return undefined
    const s = raw.trim()
    if (!s) return undefined
    if (/^(https?:|mailto:|tel:|#)/i.test(s)) return s
    if (s.startsWith("/") && !s.startsWith("//")) return s
    if (/^data:image\\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s
    return undefined
}

function sanitizeChromeStyle(raw: any): Record<string, any> | undefined {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined
    const out: Record<string, any> = {}
    for (const key of Object.keys(raw)) {
        if (!ALLOWED_STYLE_KEYS.has(key)) continue
        const val = raw[key]
        if (typeof val === "string" || typeof val === "number") out[key] = val
    }
    return Object.keys(out).length > 0 ? out : undefined
}

function normalizePathMatch(rawHref: string | undefined): string {
    if (!rawHref) return ""
    try {
        const cleaned = rawHref.split("#")[0].split("?")[0].trim()
        if (!cleaned) return ""
        const path = cleaned.startsWith("http") ? new URL(cleaned).pathname : cleaned
        const stripped = path.replace(/\\/+$/, "")
        return stripped || "/"
    } catch {
        return ""
    }
}

function renderChromeNode(node: any, key: string, ctx: any): React.ReactNode {
    if (!node || typeof node !== "object") return null
    const role = typeof node.role === "string" ? node.role : ""
    if (role && ctx.hiddenRoles && ctx.hiddenRoles[role]) return null

    const rawTag = String(node.tag || "div")
    const lowerTag = rawTag.toLowerCase()
    if (ALLOWED_SVG_TAGS.has(rawTag) || ALLOWED_SVG_TAGS.has(lowerTag)) {
        const svgTag = ALLOWED_SVG_TAGS.has(rawTag) ? rawTag : lowerTag
        const svgProps: Record<string, any> = { key }
        const st = sanitizeChromeStyle(node.style)
        if (st) svgProps.style = st
        if (node.ariaLabel) svgProps["aria-label"] = node.ariaLabel
        if (node.attrs && typeof node.attrs === "object") {
            for (const [k, v] of Object.entries(node.attrs)) {
                const mapped = SVG_ATTR_MAP[k]
                if (mapped && (typeof v === "string" || typeof v === "number")) {
                    svgProps[mapped] = v
                }
            }
        }
        const kids: React.ReactNode[] = []
        if (typeof node.text === "string" && node.text.length > 0) kids.push(node.text)
        if (Array.isArray(node.children)) {
            node.children.forEach((c: any, idx: number) => {
                const r = renderChromeNode(c, key + "-" + idx, ctx)
                if (r !== null) kids.push(r)
            })
        }
        return React.createElement(svgTag, svgProps, ...kids)
    }

    let tag = ALLOWED_HTML_TAGS.has(lowerTag) ? lowerTag : "div"
    const style = sanitizeChromeStyle(node.style) || {}
    const roleClassMap = ctx.roleClassMap || NAVBAR_ROLE_CLASS_MAP
    const className = role && roleClassMap[role] ? roleClassMap[role] : (role === "nav-link" && ctx.linkClass ? ctx.linkClass : undefined)
    const propsOut: Record<string, any> = { key }
    if (className) propsOut.className = className
    if (ctx.navbar && (!role || role === "nav") && (tag === "div" || tag === "nav" || tag === "section")) {
        propsOut["data-navbar-surface"] = "true"
    }
    if (node.ariaLabel) propsOut["aria-label"] = node.ariaLabel

    if (tag === "br") {
        return React.createElement("br", { key })
    }
    if (tag === "img") {
        const src = safeChromeUrl(node.src)
        if (!src) return null
        propsOut.src = src
        propsOut.alt = typeof node.alt === "string" ? node.alt : ""
        propsOut.style = { display: "block", ...style }
        return React.createElement("img", propsOut)
    }

    if (role === "dropdown-trigger" && typeof node.dropdownIndex === "number" && ctx.onDropdownToggle) {
        const ddIdx = node.dropdownIndex
        if (ctx.showDropdowns) {
            const isOpen = ctx.openDropdown === ddIdx
            tag = "button"
            propsOut.type = "button"
            propsOut["aria-haspopup"] = "menu"
            propsOut["aria-expanded"] = isOpen
            propsOut.ref = (el: any) => {
                if (ctx.triggerRefs) ctx.triggerRefs[ddIdx] = el
            }
            propsOut.onClick = () => ctx.onDropdownToggle(ddIdx)
            if (isOpen && ctx.accentColor) style.color = ctx.accentColor
            style.cursor = "pointer"
        } else {
            const fallbackHref = safeChromeUrl(node.href) || (ctx.dropdownFallbackHref ? ctx.dropdownFallbackHref(ddIdx) : "#")
            tag = "a"
            propsOut.href = fallbackHref || "#"
            propsOut.className = roleClassMap["nav-link"] || "readdy-navbar-link"
        }
    } else if (role === "mobile-trigger" && ctx.onMobileToggle) {
        tag = "button"
        propsOut.type = "button"
        propsOut["aria-label"] = node.ariaLabel || "開啟選單"
        propsOut["aria-expanded"] = Boolean(ctx.mobileOpen)
        propsOut.onClick = ctx.onMobileToggle
        style.cursor = "pointer"
    } else if (tag === "a") {
        const href = safeChromeUrl(node.href)
        if (href) propsOut.href = href
        if (node.target === "_blank") {
            propsOut.target = "_blank"
            propsOut.rel = node.rel || "noopener noreferrer"
        }
        if (role === "nav-link" && href && ctx.currentPath) {
            const linkPath = normalizePathMatch(href)
            if (linkPath && linkPath === ctx.currentPath) {
                propsOut["data-active"] = "true"
                if (ctx.activeLinkColor) style.color = ctx.activeLinkColor
            }
        }
    } else if (tag === "button") {
        propsOut.type = "button"
    }

    if (Object.keys(style).length > 0) propsOut.style = style
    const kids: React.ReactNode[] = []
    if (typeof node.text === "string" && node.text.length > 0) kids.push(node.text)
    if (Array.isArray(node.children)) {
        node.children.forEach((c: any, idx: number) => {
            const r = renderChromeNode(c, key + "-" + idx, ctx)
            if (r !== null) kids.push(r)
        })
    }
    return React.createElement(tag, propsOut, ...kids)
}
`;

export function buildNavbarCodeComponent(presetsByLocale?: Record<string, NavbarWidgetSpec>): CodeComponentBundle {
  const presetsMap = buildNavbarPresetsMap(presetsByLocale);
  const presetsJson = serializePresetJson(presetsMap);
  const intrinsicHeight = Math.max(48, Math.min(260, Math.round(presetsMap.default?.height || 80)));
  const source = `import * as React from "react"
import * as ReactDOM from "react-dom"
import { addPropertyControls, ControlType } from "framer"

const SITE_PRESETS: Record<string, any> = ${presetsJson}

type ToggleMode = "inherit" | "show" | "hide"

function resolveToggle(mode: ToggleMode | undefined, presetVal: boolean | undefined, fallback = true): boolean {
    if (mode === "show") return true
    if (mode === "hide") return false
    return typeof presetVal === "boolean" ? presetVal : fallback
}

function pickStr(override: string | undefined, fallback: string | undefined, emptyFallback = ""): string {
    if (typeof override === "string" && override.trim()) return override.trim()
    if (typeof fallback === "string" && fallback.trim()) return fallback.trim()
    return emptyFallback
}

function pickNum(override: number | undefined, fallback: number | undefined, defaultNum: number): number {
    if (typeof override === "number" && Number.isFinite(override) && override > 0) return override
    if (typeof fallback === "number" && Number.isFinite(fallback) && fallback > 0) return fallback
    return defaultNum
}

function sanitizeCss(raw: string | undefined): string {
    return String(raw || "").replace(/<\\/?style[^>]*>/gi, "")
}
${CHROME_TREE_RENDERER_SNIPPET}
/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight auto
 * @framerIntrinsicWidth 1440
 * @framerIntrinsicHeight ${intrinsicHeight}
 */
export default function ReaddyNavbar(props: {
    locale: string
    showTopBar: ToggleMode
    showDropdowns: ToggleMode
    showMobileMenu: ToggleMode
    showCta: ToggleMode
    showLangSwitcher: ToggleMode
    layoutStyle: "inherit" | "split" | "centered" | "left"
    mobileBreakpoint: number
    height: number
    maxWidth: number
    paddingX: number
    navGap: number
    backdropBlur: number
    bgColor: string
    scrolledBgColor: string
    scrolledTextColor?: string
    scrolledShadow?: string
    scrolledBackdropBlur: number
    scrollStyleEnabled?: boolean
    scrollOffset: number
    textColor: string
    accentColor: string
    dropdownBg: string
    dropdownTextColor: string
    drawerBg: string
    drawerTextColor: string
    fontFamily: string
    fontSize: number
    customCss: string
    configJson: string
    style?: React.CSSProperties
}) {
    const rootRef = React.useRef<HTMLElement | null>(null)
    const triggerRefs = React.useRef<Record<number, HTMLButtonElement | null>>({})
    const menuRef = React.useRef<HTMLDivElement | null>(null)
    const [openDropdown, setOpenDropdown] = React.useState<number | null>(null)
    const [mobileOpen, setMobileOpen] = React.useState(false)
    const [scrolled, setScrolled] = React.useState(false)
    const [box, setBox] = React.useState<{ left: number; top: number; width: number } | null>(null)
    const [containerWidth, setContainerWidth] = React.useState<number>(() =>
        typeof window !== "undefined" && typeof window.innerWidth === "number" && window.innerWidth > 0
            ? window.innerWidth
            : 1440
    )

    const preset = React.useMemo(() => {
        const key = String(props.locale || "default").trim().toLowerCase() || "default"
        const base = SITE_PRESETS[key] || SITE_PRESETS["default"] || Object.values(SITE_PRESETS)[0] || {}
        let override: Record<string, any> | null = null
        if (props.configJson && props.configJson.trim()) {
            try {
                const parsed = JSON.parse(props.configJson)
                if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) override = parsed
            } catch {
                override = null
            }
        }
        return override ? { ...base, ...override } : base
    }, [props.locale, props.configJson])

    const mobileBreakpoint = pickNum(props.mobileBreakpoint, preset.mobileBreakpoint, 1024)
    const isMobile = containerWidth < mobileBreakpoint

    const showTopBar = resolveToggle(props.showTopBar, preset.showTopBar, true)
    const showDropdowns = resolveToggle(props.showDropdowns, preset.showDropdowns, true)
    const showMobileMenu = resolveToggle(props.showMobileMenu, preset.showMobileMenu, true)
    const showCta = resolveToggle(props.showCta, preset.showCta, Boolean(preset.ctaLabel))
    const showLangSwitcher = resolveToggle(props.showLangSwitcher, preset.showLangSwitcher, Array.isArray(preset.langLinks) && preset.langLinks.length >= 2)
    const layoutStyle = props.layoutStyle && props.layoutStyle !== "inherit" ? props.layoutStyle : (preset.layoutStyle || "split")

    const navHeight = pickNum(props.height, preset.height, 76)
    const maxWidth = pickNum(props.maxWidth, preset.maxWidth, 1280)
    const paddingX = pickNum(props.paddingX, preset.paddingX, 24)
    const navGap = pickNum(props.navGap, preset.navGap, 24)
    const blurPx = typeof props.backdropBlur === "number" && props.backdropBlur >= 0
        ? props.backdropBlur
        : (typeof preset.backdropBlur === "number" && preset.backdropBlur >= 0 ? preset.backdropBlur : 0)

    const bgColor = pickStr(props.bgColor, preset.bgColor, "rgba(255, 255, 255, 0.94)")
    const textColor = pickStr(props.textColor, preset.textColor, "#1f1b18")
    const brandColor = pickStr(undefined, preset.brandColor, textColor)
    const accentColor = pickStr(props.accentColor, preset.accentColor, "#b37900")
    const capturedScrollBg = preset.scrolledBgColor !== preset.bgColor ? preset.scrolledBgColor : undefined
    const scrolledBgColor = pickStr(props.scrolledBgColor, props.accentColor ? undefined : capturedScrollBg, accentColor)
    const useCapturedText = !props.scrolledBgColor && !props.accentColor && Boolean(capturedScrollBg)
    const scrolledTextColor = pickStr(props.scrolledTextColor, useCapturedText ? preset.scrolledTextColor : undefined, readableNavText(scrolledBgColor, textColor))
    const scrollStyleEnabled = props.scrollStyleEnabled ?? preset.scrollStyleEnabled ?? true
    const scrollOffset = props.scrollOffset >= 0 ? props.scrollOffset : Math.max(0, preset.scrollOffset ?? 0)
    const scrolledBlurPx = props.scrolledBackdropBlur >= 0 ? props.scrolledBackdropBlur : preset.scrolledBackdropBlur
    const activeLinkColor = pickStr(props.accentColor, preset.activeLinkColor, accentColor)
    const borderColor = pickStr(undefined, preset.borderColor, "transparent")
    const shadow = pickStr(undefined, preset.shadow, "none")
    const scrolledShadow = pickStr(props.scrolledShadow, preset.scrolledShadow, shadow)
    const fontFamily = pickStr(props.fontFamily, preset.fontFamily, "inherit")
    const brandFontFamily = pickStr(undefined, preset.brandFontFamily, fontFamily)
    const fontSize = pickNum(props.fontSize, preset.fontSize, 15)
    const fontWeight = pickNum(undefined, preset.fontWeight, 500)
    const ctaBgColor = pickStr(undefined, preset.ctaBgColor, accentColor)
    const ctaTextColor = pickStr(undefined, preset.ctaTextColor, "#ffffff")
    const ctaBorderColor = pickStr(undefined, preset.ctaBorderColor, "")
    const ctaRadius = typeof preset.ctaBorderRadius === "number" && preset.ctaBorderRadius >= 0 ? preset.ctaBorderRadius : 999
    const dropdownBg = pickStr(props.dropdownBg, preset.dropdownBg, "#161616")
    const dropdownTextColor = pickStr(props.dropdownTextColor, preset.dropdownTextColor, "#ffffff")
    const dropdownRadius = typeof preset.dropdownRadius === "number" && preset.dropdownRadius >= 0 ? preset.dropdownRadius : 12
    const dropdownShadow = pickStr(undefined, preset.dropdownShadow, "0 12px 32px rgba(0, 0, 0, 0.28)")
    const drawerBg = pickStr(props.drawerBg, preset.drawerBg, "#fdf9f6")
    const drawerTextColor = pickStr(props.drawerTextColor, preset.drawerTextColor, "#2d2725")

    const items = React.useMemo(() => {
        const list = Array.isArray(preset.items) ? preset.items : []
        return list.filter((item: any) => item && typeof item.label === "string" && item.label.trim())
    }, [preset.items])

    const mobileLinks = React.useMemo(() => {
        if (items.length > 0) return items
        const fallback = Array.isArray(preset.mobileLinks) ? preset.mobileLinks : []
        return fallback
            .filter((item: any) => item && typeof item.label === "string" && typeof item.href === "string")
            .map((item: any) => ({ label: item.label, href: item.href }))
    }, [items, preset.mobileLinks])

    const langLinks = React.useMemo(() => {
        const list = Array.isArray(preset.langLinks) ? preset.langLinks : []
        return list.filter((item: any) => item && typeof item.label === "string" && typeof item.href === "string")
    }, [preset.langLinks])

    const selectedTree = React.useMemo(() => {
        if (isMobile && preset.mobileTree) return preset.mobileTree
        if (!isMobile && containerWidth < 1024 && preset.tabletTree) return preset.tabletTree
        return preset.desktopTree || null
    }, [isMobile, containerWidth, preset.mobileTree, preset.tabletTree, preset.desktopTree])

    const currentPath = typeof window !== "undefined" && window.location && typeof window.location.pathname === "string"
        ? normalizePathMatch(window.location.pathname)
        : ""

    React.useEffect(() => {
        const el = rootRef.current
        const readWidth = () => {
            const w = el && typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect().width : 0
            if (w > 0) setContainerWidth(w)
            else if (typeof window !== "undefined" && typeof window.innerWidth === "number" && window.innerWidth > 0) {
                setContainerWidth(window.innerWidth)
            }
        }
        readWidth()
        if (typeof ResizeObserver === "function" && el) {
            const observer = new ResizeObserver((entries) => {
                const nextW = entries[0]?.contentRect?.width
                if (typeof nextW === "number" && nextW > 0) setContainerWidth(nextW)
            })
            observer.observe(el)
            return () => observer.disconnect()
        }
        if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
            window.addEventListener("resize", readWidth)
            return () => window.removeEventListener("resize", readWidth)
        }
    }, [])

    React.useEffect(() => {
        if (typeof window === "undefined" || typeof window.addEventListener !== "function") return
        if (!scrollStyleEnabled) {
            setScrolled(false)
            return
        }
        const onScroll = () => setScrolled((window.scrollY || 0) > scrollOffset)
        onScroll()
        window.addEventListener("scroll", onScroll, { passive: true })
        return () => window.removeEventListener("scroll", onScroll)
    }, [scrollStyleEnabled, scrollOffset])

    React.useEffect(() => {
        if (isMobile) setOpenDropdown(null)
        else setMobileOpen(false)
    }, [isMobile])

    React.useEffect(() => {
        if (openDropdown === null) return
        const place = () => {
            const trigger = triggerRefs.current[openDropdown]
            const rect = trigger && typeof trigger.getBoundingClientRect === "function" ? trigger.getBoundingClientRect() : null
            if (!rect) return
            const minW = Math.max(rect.width, 180)
            const vpW = typeof window !== "undefined" && typeof window.innerWidth === "number" ? window.innerWidth : 1440
            const left = Math.max(12, Math.min(rect.left, vpW - minW - 12))
            setBox({ left, top: rect.bottom + 8, width: minW })
        }
        place()
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpenDropdown(null)
        }
        const onPointer = (event: PointerEvent) => {
            const target = event.target
            const activeTrigger = triggerRefs.current[openDropdown]
            if (
                typeof Node !== "undefined" &&
                target instanceof Node &&
                (activeTrigger?.contains(target) || menuRef.current?.contains(target))
            ) {
                return
            }
            setOpenDropdown(null)
        }
        window.addEventListener("keydown", onKey)
        window.addEventListener("pointerdown", onPointer)
        window.addEventListener("resize", place)
        window.addEventListener("scroll", place, true)
        return () => {
            window.removeEventListener("keydown", onKey)
            window.removeEventListener("pointerdown", onPointer)
            window.removeEventListener("resize", place)
            window.removeEventListener("scroll", place, true)
        }
    }, [openDropdown])

    React.useEffect(() => {
        if (!mobileOpen || typeof window === "undefined") return
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") setMobileOpen(false)
        }
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [mobileOpen])

    const activeDropdownItem = openDropdown !== null ? items[openDropdown] : null
    const activeDropdownChildren = activeDropdownItem && Array.isArray(activeDropdownItem.children) ? activeDropdownItem.children : []

    const dropdownPortal = openDropdown !== null && box && activeDropdownChildren.length > 0 && typeof document !== "undefined"
        ? ReactDOM.createPortal(
            <div
                ref={menuRef}
                role="menu"
                className="readdy-navbar-dropdown-panel"
                style={{
                    position: "fixed",
                    left: box.left,
                    top: box.top,
                    minWidth: box.width,
                    zIndex: 9999,
                    backgroundColor: dropdownBg,
                    color: dropdownTextColor,
                    fontFamily,
                    borderRadius: dropdownRadius,
                    padding: "8px",
                    boxShadow: dropdownShadow,
                    display: "flex",
                    flexDirection: "column",
                }}
            >
                {activeDropdownChildren.map((child: any, idx: number) => (
                    <a
                        key={(child.href || "") + "-" + idx}
                        href={child.href || "#"}
                        role="menuitem"
                        className="readdy-navbar-dropdown-link"
                        onClick={() => setOpenDropdown(null)}
                        style={{
                            display: "block",
                            padding: "10px 12px",
                            color: "inherit",
                            textDecoration: "none",
                            fontSize: Math.max(13, fontSize),
                            borderRadius: 8,
                            whiteSpace: "nowrap",
                        }}
                    >
                        {child.label}
                    </a>
                ))}
            </div>,
            document.body
        )
        : null

    const mobileDrawerPortal = mobileOpen && showMobileMenu && typeof document !== "undefined"
        ? ReactDOM.createPortal(
            <div
                role="dialog"
                aria-modal="true"
                className="readdy-navbar-drawer"
                style={{
                    position: "fixed",
                    inset: 0,
                    zIndex: 9999,
                    backgroundColor: drawerBg,
                    color: drawerTextColor,
                    fontFamily,
                    display: "flex",
                    flexDirection: "column",
                    padding: "20px 24px 32px",
                    overflowY: "auto",
                }}
            >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                    <span style={{ fontFamily: brandFontFamily, fontWeight: 700, fontSize: 16 }}>
                        {preset.brandName || ""}
                    </span>
                    <button
                        type="button"
                        aria-label="關閉選單"
                        className="readdy-navbar-drawer-close"
                        onClick={() => setMobileOpen(false)}
                        style={{
                            width: 40,
                            height: 40,
                            border: "none",
                            background: "transparent",
                            color: drawerTextColor,
                            fontSize: 28,
                            lineHeight: 1,
                            cursor: "pointer",
                        }}
                    >
                        ×
                    </button>
                </div>
                <nav style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
                    {mobileLinks.map((item: any, index: number) => {
                        const subLinks = showDropdowns && Array.isArray(item.children) ? item.children : []
                        const itemHref = item.href || subLinks[0]?.href || "#"
                        return (
                            <div key={(item.label || "") + "-" + index} style={{ borderBottom: "1px solid rgba(0, 0, 0, 0.08)", paddingBottom: subLinks.length ? 8 : 0 }}>
                                <a
                                    href={itemHref}
                                    className="readdy-navbar-drawer-link"
                                    onClick={() => setMobileOpen(false)}
                                    style={{
                                        display: "block",
                                        padding: "12px 4px",
                                        color: drawerTextColor,
                                        textDecoration: "none",
                                        fontSize: 16,
                                        fontWeight: 500,
                                    }}
                                >
                                    {item.label}
                                </a>
                                {subLinks.length > 0 ? (
                                    <div style={{ display: "flex", flexDirection: "column", paddingLeft: 14, gap: 2 }}>
                                        {subLinks.map((child: any, cIdx: number) => (
                                            <a
                                                key={(child.href || "") + "-" + cIdx}
                                                href={child.href || "#"}
                                                className="readdy-navbar-drawer-sublink"
                                                onClick={() => setMobileOpen(false)}
                                                style={{
                                                    display: "block",
                                                    padding: "8px 4px",
                                                    color: drawerTextColor,
                                                    opacity: 0.78,
                                                    textDecoration: "none",
                                                    fontSize: 14,
                                                }}
                                            >
                                                {child.label}
                                            </a>
                                        ))}
                                    </div>
                                ) : null}
                            </div>
                        )
                    })}
                </nav>
                {showLangSwitcher && langLinks.length > 0 ? (
                    <div className="readdy-navbar-drawer-lang" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 18 }}>
                        {langLinks.map((lang: any, lIdx: number) => (
                            <a
                                key={(lang.href || "") + "-" + lIdx}
                                href={lang.href}
                                onClick={() => setMobileOpen(false)}
                                style={{
                                    padding: "6px 12px",
                                    borderRadius: 999,
                                    border: "1px solid rgba(0, 0, 0, 0.14)",
                                    color: drawerTextColor,
                                    textDecoration: "none",
                                    fontSize: 13,
                                }}
                            >
                                {lang.label}
                            </a>
                        ))}
                    </div>
                ) : null}
                {showCta && preset.ctaLabel ? (
                    <a
                        href={preset.ctaHref || "#"}
                        className="readdy-navbar-drawer-cta"
                        onClick={() => setMobileOpen(false)}
                        style={{
                            marginTop: 20,
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            padding: "12px 24px",
                            borderRadius: ctaRadius,
                            backgroundColor: ctaBgColor,
                            color: ctaTextColor,
                            textDecoration: "none",
                            fontSize: 15,
                            fontWeight: 600,
                        }}
                    >
                        {preset.ctaLabel}
                    </a>
                ) : null}
            </div>,
            document.body
        )
        : null

    const combinedCustomCss = [sanitizeCss(preset.customCss), sanitizeCss(props.customCss)].filter(Boolean).join("\\n")
    const hasBgOverride = Boolean(props.bgColor && props.bgColor.trim())
    const hasTextOverride = Boolean(props.textColor && props.textColor.trim())
    const hasAccentOverride = Boolean(props.accentColor && props.accentColor.trim())
    const hasFontOverride = Boolean(props.fontFamily && props.fontFamily.trim())
    const hasSizeOverride = typeof props.fontSize === "number" && props.fontSize > 0
    const hasGapOverride = typeof props.navGap === "number" && props.navGap > 0

    const treeRootStyle = selectedTree && selectedTree.style ? sanitizeChromeStyle(selectedTree.style) || {} : {}
    const {
        height: _treeH,
        minHeight: _treeMinH,
        width: _treeW,
        position: _treePos,
        top: _treeTop,
        left: _treeLeft,
        right: _treeRight,
        ...restTreeRootStyle
    } = treeRootStyle

    const baseBg = hasBgOverride
        ? bgColor
        : (typeof restTreeRootStyle.backgroundColor === "string" && restTreeRootStyle.backgroundColor
            ? restTreeRootStyle.backgroundColor
            : bgColor)
    const activeBg = scrolled ? scrolledBgColor : baseBg
    const activeText = scrolled ? scrolledTextColor : textColor
    const activeShadow = scrolled
        ? scrolledShadow
        : (typeof restTreeRootStyle.boxShadow === "string" && restTreeRootStyle.boxShadow ? restTreeRootStyle.boxShadow : shadow)
    const activeBlur = scrolled && typeof scrolledBlurPx === "number" && scrolledBlurPx >= 0 ? scrolledBlurPx : blurPx
    const activeBackdrop = activeBlur > 0 ? "blur(" + activeBlur + "px)"
        : (scrolled && scrolledBlurPx === 0) || props.backdropBlur === 0 ? "none"
        : restTreeRootStyle.backdropFilter

    const cssVars: Record<string, string | number> = {
        "--rn-bg": bgColor,
        "--rn-scrolled-bg": scrolledBgColor,
        "--rn-text": activeText,
        "--rn-scrolled-text": scrolledTextColor,
        "--rn-brand": scrolled ? activeText : brandColor,
        "--rn-accent": accentColor,
        "--rn-border": borderColor,
        "--rn-height": navHeight + "px",
        "--rn-max-width": maxWidth + "px",
        "--rn-px": paddingX + "px",
        "--rn-gap": navGap + "px",
        "--rn-font": fontFamily,
        "--rn-brand-font": brandFontFamily,
        "--rn-font-size": fontSize + "px",
        "--rn-dropdown-bg": dropdownBg,
        "--rn-dropdown-text": dropdownTextColor,
        "--rn-drawer-bg": drawerBg,
        "--rn-drawer-text": drawerTextColor,
        "--rn-cta-bg": ctaBgColor,
        "--rn-cta-text": ctaTextColor,
        "--rn-cta-radius": ctaRadius + "px",
        "--rn-blur": activeBlur + "px",
    }

    const overrideRules = [
        hasTextOverride ? ".readdy-navbar-link, .readdy-navbar-dropdown-trigger { color: var(--rn-text) !important; }" : "",
        hasAccentOverride ? ".readdy-navbar-link[data-active='true'] { color: var(--rn-accent) !important; }" : "",
        hasFontOverride ? ".readdy-navbar-nav, .readdy-navbar-link, .readdy-navbar-dropdown-trigger { font-family: var(--rn-font) !important; }" : "",
        hasSizeOverride ? ".readdy-navbar-link, .readdy-navbar-dropdown-trigger { font-size: var(--rn-font-size) !important; }" : "",
        hasGapOverride ? ".readdy-navbar-nav { gap: var(--rn-gap) !important; }" : "",
    ].filter(Boolean).join("\\n")

    const baseStyleSheet = \`
.readdy-navbar { box-sizing: border-box; transition: background-color 0.25s ease, color 0.25s ease, box-shadow 0.25s ease, backdrop-filter 0.25s ease; }
.readdy-navbar[data-scrolled="true"] { background-image: none !important; }
.readdy-navbar [data-navbar-surface] { transition: background-color 0.25s ease; }
.readdy-navbar[data-scrolled="true"] [data-navbar-surface]:not(:is(.readdy-navbar-topbar, .readdy-navbar-cta, .readdy-navbar-brand, .readdy-navbar-lang) *) { background-color: transparent !important; background-image: none !important; }
.readdy-navbar[data-scrolled="true"] :is(.readdy-navbar-brand, .readdy-navbar-link, .readdy-navbar-dropdown-trigger, .readdy-navbar-lang, .readdy-navbar-mobile-trigger),
.readdy-navbar[data-scrolled="true"] :is(.readdy-navbar-brand, .readdy-navbar-link, .readdy-navbar-dropdown-trigger, .readdy-navbar-lang, .readdy-navbar-mobile-trigger) :not(svg, svg *) { color: var(--rn-text) !important; }
.readdy-navbar[data-scrolled="true"] .readdy-navbar-link[data-active="true"] { text-decoration: underline; }
.readdy-navbar[data-scrolled="true"] .readdy-navbar-cta { background-color: var(--rn-text) !important; color: var(--rn-scrolled-bg) !important; }
.readdy-navbar[data-scrolled="true"] .readdy-navbar-cta :not(svg, svg *) { color: inherit !important; }
.readdy-navbar *, .readdy-navbar *::before, .readdy-navbar *::after { box-sizing: border-box; }
.readdy-navbar ul, .readdy-navbar ol, .readdy-navbar p, .readdy-navbar h1, .readdy-navbar h2, .readdy-navbar h3, .readdy-navbar h4 { margin: 0; padding: 0; list-style: none; }
.readdy-navbar button { background: transparent; border: 0; padding: 0; font: inherit; color: inherit; }
.readdy-navbar a { color: inherit; text-decoration: none; }
.readdy-navbar-nav { scrollbar-width: none; }
.readdy-navbar-nav::-webkit-scrollbar { display: none; }
.readdy-navbar-nav a, .readdy-navbar-nav button, .readdy-navbar-nav li { white-space: nowrap; flex-shrink: 0; }
.readdy-navbar-link, .readdy-navbar-dropdown-trigger { color: var(--rn-text); white-space: nowrap; flex-shrink: 0; transition: color 0.2s ease, opacity 0.2s ease; }
.readdy-navbar-link:hover, .readdy-navbar-dropdown-trigger:hover { color: var(--rn-accent); opacity: 1; }
.readdy-navbar-dropdown-link:hover { background-color: rgba(255, 255, 255, 0.1); }
@media (prefers-reduced-motion: reduce) { .readdy-navbar, .readdy-navbar * { transition: none !important; } }
\${overrideRules}
\${combinedCustomCss}
\`

    const {
        height: _framerHeight,
        minHeight: _framerMinHeight,
        ...restPropsStyle
    } = (props.style || {}) as Record<string, any>

    if (selectedTree) {
        const treeCtx = {
            navbar: true,
            roleClassMap: NAVBAR_ROLE_CLASS_MAP,
            hiddenRoles: {
                topbar: !showTopBar,
                cta: !showCta,
                "lang-switcher": !showLangSwitcher,
                "mobile-trigger": !showMobileMenu,
            },
            showDropdowns,
            openDropdown,
            triggerRefs: triggerRefs.current,
            onDropdownToggle: (idx: number) => setOpenDropdown((prev) => (prev === idx ? null : idx)),
            dropdownFallbackHref: (idx: number) => items[idx]?.href || items[idx]?.children?.[0]?.href || "#",
            onMobileToggle: () => setMobileOpen((prev) => !prev),
            mobileOpen,
            accentColor,
            activeLinkColor,
            currentPath,
        }
        const treeChildren = Array.isArray(selectedTree.children) ? selectedTree.children : []
        return (
            <header
                ref={rootRef}
                className="readdy-navbar"
                data-scrolled={scrolled ? "true" : "false"}
                data-layout={layoutStyle}
                data-mobile={isMobile ? "true" : "false"}
                style={{
                    ...cssVars,
                    ...restTreeRootStyle,
                    width: "100%",
                    height: "auto",
                    backgroundColor: activeBg,
                    color: activeText,
                    fontFamily: hasFontOverride ? fontFamily : (restTreeRootStyle.fontFamily || fontFamily),
                    borderBottom: restTreeRootStyle.borderBottom || (borderColor && borderColor !== "transparent" ? "1px solid " + borderColor : undefined),
                    boxShadow: activeShadow && activeShadow !== "none" ? activeShadow : undefined,
                    backdropFilter: activeBackdrop,
                    WebkitBackdropFilter: activeBackdrop ?? restTreeRootStyle.WebkitBackdropFilter,
                    ...restPropsStyle,
                }}
            >
                <style>{baseStyleSheet}</style>
                {treeChildren.map((child: any, idx: number) => renderChromeNode(child, "root-" + idx, treeCtx))}
                {dropdownPortal}
                {mobileDrawerPortal}
            </header>
        )
    }

    return (
        <header
            ref={rootRef}
            className="readdy-navbar"
            data-scrolled={scrolled ? "true" : "false"}
            data-layout={layoutStyle}
            data-mobile={isMobile ? "true" : "false"}
            style={{
                ...cssVars,
                width: "100%",
                height: "auto",
                minHeight: navHeight,
                backgroundColor: activeBg,
                color: activeText,
                fontFamily,
                borderBottom: borderColor && borderColor !== "transparent" ? "1px solid " + borderColor : undefined,
                boxShadow: activeShadow && activeShadow !== "none" ? activeShadow : undefined,
                backdropFilter: activeBackdrop,
                WebkitBackdropFilter: activeBackdrop,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "0 " + paddingX + "px",
                ...restPropsStyle,
            }}
        >
            <style>{baseStyleSheet}</style>
            <div
                className="readdy-navbar-inner"
                style={{
                    width: "100%",
                    maxWidth,
                    minHeight: navHeight,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: layoutStyle === "left" ? "flex-start" : "space-between",
                    gap: navGap,
                }}
            >
                <a
                    href={preset.brandHref || "/"}
                    className="readdy-navbar-brand"
                    style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 10,
                        color: brandColor,
                        textDecoration: "none",
                        flexShrink: 0,
                    }}
                >
                    {preset.brandLogoSrc ? (
                        <img
                            src={preset.brandLogoSrc}
                            alt={preset.brandName || "Logo"}
                            className="readdy-navbar-logo"
                            style={{
                                height: Number(preset.brandLogoHeight) || 34,
                                width: "auto",
                                objectFit: "contain",
                                display: "block",
                            }}
                        />
                    ) : null}
                    {preset.brandName || preset.brandSubtitle ? (
                        <span style={{ display: "inline-flex", flexDirection: "column", lineHeight: 1.2 }}>
                            {preset.brandName ? (
                                <span
                                    className="readdy-navbar-brand-name"
                                    style={{
                                        fontFamily: brandFontFamily,
                                        fontSize: 17,
                                        fontWeight: 700,
                                        whiteSpace: "nowrap",
                                    }}
                                >
                                    {preset.brandName}
                                </span>
                            ) : null}
                            {preset.brandSubtitle ? (
                                <span
                                    className="readdy-navbar-brand-sub"
                                    style={{
                                        fontSize: 11,
                                        opacity: 0.72,
                                        whiteSpace: "nowrap",
                                    }}
                                >
                                    {preset.brandSubtitle}
                                </span>
                            ) : null}
                        </span>
                    ) : null}
                </a>

                {!isMobile ? (
                    <nav
                        aria-label="主導覽"
                        className="readdy-navbar-nav"
                        style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: layoutStyle === "centered" ? "center" : "flex-start",
                            gap: navGap,
                            flex: layoutStyle === "centered" ? 1 : undefined,
                            flexWrap: "nowrap",
                        }}
                    >
                        {items.map((item: any, idx: number) => {
                            const hasChildren = Array.isArray(item.children) && item.children.length > 0
                            if (showDropdowns && hasChildren) {
                                const isOpen = openDropdown === idx
                                return (
                                    <button
                                        key={(item.label || "") + "-" + idx}
                                        ref={(el) => { triggerRefs.current[idx] = el }}
                                        type="button"
                                        aria-haspopup="menu"
                                        aria-expanded={isOpen}
                                        className="readdy-navbar-dropdown-trigger"
                                        onClick={() => setOpenDropdown((prev) => (prev === idx ? null : idx))}
                                        style={{
                                            display: "inline-flex",
                                            alignItems: "center",
                                            gap: 5,
                                            padding: "6px 2px",
                                            border: "none",
                                            background: "transparent",
                                            color: isOpen ? accentColor : activeText,
                                            fontFamily,
                                            fontSize,
                                            fontWeight,
                                            cursor: "pointer",
                                            whiteSpace: "nowrap",
                                        }}
                                    >
                                        <span>{item.label}</span>
                                        <span aria-hidden="true" style={{ fontSize: 10, lineHeight: 1 }}>▾</span>
                                    </button>
                                )
                            }
                            const linkHref = item.href || (hasChildren ? item.children[0]?.href : undefined) || "#"
                            return (
                                <a
                                    key={(item.label || "") + "-" + idx}
                                    href={linkHref}
                                    className="readdy-navbar-link"
                                    style={{
                                        color: activeText,
                                        textDecoration: "none",
                                        fontFamily,
                                        fontSize,
                                        fontWeight,
                                        whiteSpace: "nowrap",
                                    }}
                                >
                                    {item.label}
                                </a>
                            )
                        })}
                    </nav>
                ) : null}

                <div
                    className="readdy-navbar-actions"
                    style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 10,
                        flexShrink: 0,
                        marginLeft: layoutStyle === "left" ? "auto" : undefined,
                    }}
                >
                    {!isMobile && showLangSwitcher && langLinks.length > 0 ? (
                        <div className="readdy-navbar-lang" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                            {langLinks.map((lang: any, idx: number) => (
                                <a
                                    key={(lang.href || "") + "-" + idx}
                                    href={lang.href}
                                    className="readdy-navbar-lang-link"
                                    style={{
                                        color: activeText,
                                        opacity: 0.85,
                                        textDecoration: "none",
                                        fontSize: Math.max(12, fontSize - 2),
                                        fontWeight: 500,
                                        whiteSpace: "nowrap",
                                    }}
                                >
                                    {lang.label}
                                </a>
                            ))}
                        </div>
                    ) : null}

                    {!isMobile && showCta && preset.secondaryCtaLabel ? (
                        <a
                            href={preset.secondaryCtaHref || "#"}
                            className="readdy-navbar-cta-secondary"
                            style={{
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                padding: "8px 14px",
                                borderRadius: ctaRadius,
                                border: "1px solid " + (ctaBorderColor || activeText),
                                color: activeText,
                                textDecoration: "none",
                                fontSize: Math.max(12, fontSize - 1),
                                fontWeight: 600,
                                whiteSpace: "nowrap",
                            }}
                        >
                            {preset.secondaryCtaLabel}
                        </a>
                    ) : null}

                    {!isMobile && showCta && preset.ctaLabel ? (
                        <a
                            href={preset.ctaHref || "#"}
                            className="readdy-navbar-cta"
                            style={{
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                padding: "8px 16px",
                                borderRadius: ctaRadius,
                                backgroundColor: ctaBgColor,
                                color: ctaTextColor,
                                border: ctaBorderColor ? "1px solid " + ctaBorderColor : "none",
                                textDecoration: "none",
                                fontSize: Math.max(12, fontSize - 1),
                                fontWeight: 600,
                                whiteSpace: "nowrap",
                            }}
                        >
                            {preset.ctaLabel}
                        </a>
                    ) : null}

                    {isMobile && showMobileMenu ? (
                        <button
                            type="button"
                            aria-label="開啟選單"
                            aria-expanded={mobileOpen}
                            className="readdy-navbar-mobile-trigger"
                            onClick={() => setMobileOpen((prev) => !prev)}
                            style={{
                                width: 40,
                                height: 40,
                                padding: 0,
                                border: "none",
                                background: "transparent",
                                color: activeText,
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                cursor: "pointer",
                            }}
                        >
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                                <line x1="3" y1="6" x2="21" y2="6" />
                                <line x1="3" y1="12" x2="21" y2="12" />
                                <line x1="3" y1="18" x2="21" y2="18" />
                            </svg>
                        </button>
                    ) : null}
                </div>
            </div>
            {dropdownPortal}
            {mobileDrawerPortal}
        </header>
    )
}

ReaddyNavbar.defaultProps = {
    locale: "default",
    showTopBar: "inherit",
    showDropdowns: "inherit",
    showMobileMenu: "inherit",
    showCta: "inherit",
    showLangSwitcher: "inherit",
    layoutStyle: "inherit",
    mobileBreakpoint: 0,
    height: 0,
    maxWidth: 0,
    paddingX: 0,
    navGap: 0,
    backdropBlur: -1,
    bgColor: "",
    scrolledBgColor: "",
    scrolledTextColor: "",
    scrolledShadow: "",
    scrolledBackdropBlur: -1,
    scrollOffset: -1,
    textColor: "",
    accentColor: "",
    dropdownBg: "",
    dropdownTextColor: "",
    drawerBg: "",
    drawerTextColor: "",
    fontFamily: "",
    fontSize: 0,
    customCss: "",
    configJson: "",
}

addPropertyControls(ReaddyNavbar, {
    locale: { type: ControlType.String, title: "Locale" },
    showTopBar: { type: ControlType.Enum, title: "Show Top Bar", options: ["inherit", "show", "hide"], optionTitles: ["Inherit", "Show", "Hide"] },
    showDropdowns: { type: ControlType.Enum, title: "Show Dropdowns", options: ["inherit", "show", "hide"], optionTitles: ["Inherit", "Show", "Hide"] },
    showMobileMenu: { type: ControlType.Enum, title: "Show Mobile Menu", options: ["inherit", "show", "hide"], optionTitles: ["Inherit", "Show", "Hide"] },
    showCta: { type: ControlType.Enum, title: "Show CTA", options: ["inherit", "show", "hide"], optionTitles: ["Inherit", "Show", "Hide"] },
    showLangSwitcher: { type: ControlType.Enum, title: "Show Lang Switch", options: ["inherit", "show", "hide"], optionTitles: ["Inherit", "Show", "Hide"] },
    layoutStyle: { type: ControlType.Enum, title: "Nav Layout", options: ["inherit", "split", "centered", "left"], optionTitles: ["Inherit", "Split", "Centered", "Left"] },
    mobileBreakpoint: { type: ControlType.Number, title: "Mobile BP", min: 0, max: 1440, step: 1 },
    height: { type: ControlType.Number, title: "Nav Height", min: 0, max: 200, step: 1 },
    maxWidth: { type: ControlType.Number, title: "Max Width", min: 0, max: 1920, step: 10 },
    paddingX: { type: ControlType.Number, title: "Padding X", min: 0, max: 120, step: 2 },
    navGap: { type: ControlType.Number, title: "Nav Gap", min: 0, max: 80, step: 2 },
    backdropBlur: { type: ControlType.Number, title: "Backdrop Blur", min: -1, max: 40, step: 1 },
    bgColor: { type: ControlType.String, title: "Nav BG" },
    scrollStyleEnabled: { type: ControlType.Boolean, title: "Scroll Style", defaultValue: true },
    scrollOffset: { type: ControlType.Number, title: "Scroll Offset", min: -1, max: 1000, step: 1, defaultValue: -1, description: "-1 uses the preset (0 px by default)." },
    scrolledBgColor: { type: ControlType.Color, title: "Scrolled BG", optional: true },
    scrolledTextColor: { type: ControlType.Color, title: "Scrolled Text", optional: true },
    scrolledShadow: { type: ControlType.String, title: "Scrolled Shadow", placeholder: "CSS box-shadow or none" },
    scrolledBackdropBlur: { type: ControlType.Number, title: "Scrolled Blur", min: -1, max: 40, step: 1, defaultValue: -1, description: "-1 uses the preset or the base blur." },
    textColor: { type: ControlType.String, title: "Nav Text" },
    accentColor: { type: ControlType.String, title: "Nav Accent" },
    dropdownBg: { type: ControlType.String, title: "Dropdown BG" },
    dropdownTextColor: { type: ControlType.String, title: "Dropdown Text" },
    drawerBg: { type: ControlType.String, title: "Mobile Drawer BG" },
    drawerTextColor: { type: ControlType.String, title: "Mobile Drawer Text" },
    fontFamily: { type: ControlType.String, title: "Font Family" },
    fontSize: { type: ControlType.Number, title: "Nav Font Size", min: 0, max: 28, step: 1 },
    customCss: { type: ControlType.String, title: "Custom CSS", displayTextArea: true },
    configJson: { type: ControlType.String, title: "Config JSON", displayTextArea: true },
})
`;
  return { filePath: "ReaddyNavbar.tsx", source };
}

export function buildFooterCodeComponent(presetsByLocale?: Record<string, FooterWidgetSpec>): CodeComponentBundle {
  const presetsJson = serializePresetJson(buildFooterPresetsMap(presetsByLocale));
  const source = `import * as React from "react"
import { addPropertyControls, ControlType } from "framer"

const SITE_PRESETS: Record<string, any> = ${presetsJson}

type ToggleMode = "inherit" | "show" | "hide"

function resolveToggle(mode: ToggleMode | undefined, presetVal: boolean | undefined, fallback = true): boolean {
    if (mode === "show") return true
    if (mode === "hide") return false
    return typeof presetVal === "boolean" ? presetVal : fallback
}

function pickStr(override: string | undefined, fallback: string | undefined, emptyFallback = ""): string {
    if (typeof override === "string" && override.trim()) return override.trim()
    if (typeof fallback === "string" && fallback.trim()) return fallback.trim()
    return emptyFallback
}

function pickNum(override: number | undefined, fallback: number | undefined, defaultNum: number): number {
    if (typeof override === "number" && Number.isFinite(override) && override > 0) return override
    if (typeof fallback === "number" && Number.isFinite(fallback) && fallback > 0) return fallback
    return defaultNum
}

function sanitizeCss(raw: string | undefined): string {
    return String(raw || "").replace(/<\\/?style[^>]*>/gi, "")
}
${CHROME_TREE_RENDERER_SNIPPET}
/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight auto
 * @framerIntrinsicWidth 1440
 * @framerIntrinsicHeight 360
 */
export default function ReaddyFooter(props: {
    locale: string
    showBrand: ToggleMode
    showContact: ToggleMode
    showColumns: ToggleMode
    showCta: ToggleMode
    showBottomBar: ToggleMode
    maxWidth: number
    paddingY: number
    paddingX: number
    columnGap: number
    bgColor: string
    textColor: string
    mutedTextColor: string
    headingColor: string
    accentColor: string
    borderColor: string
    fontFamily: string
    fontSize: number
    customCss: string
    configJson: string
    style?: React.CSSProperties
}) {
    const rootRef = React.useRef<HTMLElement | null>(null)
    const [containerWidth, setContainerWidth] = React.useState<number>(() =>
        typeof window !== "undefined" && typeof window.innerWidth === "number" && window.innerWidth > 0
            ? window.innerWidth
            : 1440
    )

    const preset = React.useMemo(() => {
        const key = String(props.locale || "default").trim().toLowerCase() || "default"
        const base = SITE_PRESETS[key] || SITE_PRESETS["default"] || Object.values(SITE_PRESETS)[0] || {}
        let override: Record<string, any> | null = null
        if (props.configJson && props.configJson.trim()) {
            try {
                const parsed = JSON.parse(props.configJson)
                if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) override = parsed
            } catch {
                override = null
            }
        }
        return override ? { ...base, ...override } : base
    }, [props.locale, props.configJson])

    React.useEffect(() => {
        const el = rootRef.current
        const readWidth = () => {
            const w = el && typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect().width : 0
            if (w > 0) setContainerWidth(w)
            else if (typeof window !== "undefined" && typeof window.innerWidth === "number" && window.innerWidth > 0) {
                setContainerWidth(window.innerWidth)
            }
        }
        readWidth()
        if (typeof ResizeObserver === "function" && el) {
            const observer = new ResizeObserver((entries) => {
                const nextW = entries[0]?.contentRect?.width
                if (typeof nextW === "number" && nextW > 0) setContainerWidth(nextW)
            })
            observer.observe(el)
            return () => observer.disconnect()
        }
        if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
            window.addEventListener("resize", readWidth)
            return () => window.removeEventListener("resize", readWidth)
        }
    }, [])

    const showBrand = resolveToggle(props.showBrand, preset.showBrand, true)
    const showContact = resolveToggle(props.showContact, preset.showContact, true)
    const showColumns = resolveToggle(props.showColumns, preset.showColumns, true)
    const showCta = resolveToggle(props.showCta, preset.showCta, true)
    const showBottomBar = resolveToggle(props.showBottomBar, preset.showBottomBar, true)

    const bgColor = pickStr(props.bgColor, preset.bgColor, "#101620")
    const textColor = pickStr(props.textColor, preset.textColor, "#f8f4ee")
    const mutedTextColor = pickStr(props.mutedTextColor, preset.mutedTextColor, textColor)
    const headingColor = pickStr(props.headingColor, preset.headingColor, textColor)
    const accentColor = pickStr(props.accentColor, preset.accentColor, "#b37900")
    const borderColor = pickStr(props.borderColor, preset.borderColor, "rgba(255, 255, 255, 0.12)")
    const ctaBgColor = pickStr(undefined, preset.ctaBgColor, accentColor)
    const ctaTextColor = pickStr(undefined, preset.ctaTextColor, "#ffffff")
    const fontFamily = pickStr(props.fontFamily, preset.fontFamily, "inherit")
    const headingFontFamily = pickStr(undefined, preset.headingFontFamily, fontFamily)
    const fontSize = pickNum(props.fontSize, preset.fontSize, 14)
    const maxWidth = pickNum(props.maxWidth, preset.maxWidth, 1280)
    const paddingY = pickNum(props.paddingY, preset.paddingY, 56)
    const paddingX = pickNum(props.paddingX, preset.paddingX, 24)
    const columnGap = pickNum(props.columnGap, preset.columnGap, 32)

    const columns = React.useMemo(() => {
        const raw = Array.isArray(preset.columns) ? preset.columns : []
        return raw.filter((col: any) => col && (col.title || (Array.isArray(col.links) && col.links.length > 0)))
    }, [preset.columns])
    const contactLines = React.useMemo(() => (Array.isArray(preset.contactLines) ? preset.contactLines : []), [preset.contactLines])
    const quickLinks = React.useMemo(() => (Array.isArray(preset.quickLinks) ? preset.quickLinks : []), [preset.quickLinks])
    const buttons = React.useMemo(() => (Array.isArray(preset.buttons) ? preset.buttons : []), [preset.buttons])
    const legalLinks = React.useMemo(() => (Array.isArray(preset.legalLinks) ? preset.legalLinks : []), [preset.legalLinks])

    const isStacked = containerWidth < 960
    const colGridCount = containerWidth >= 960
        ? Math.max(1, Math.min(columns.length || 1, 4))
        : containerWidth >= 640
            ? Math.min(2, Math.max(1, columns.length))
            : 1

    const combinedCustomCss = [sanitizeCss(preset.customCss), sanitizeCss(props.customCss)].filter(Boolean).join("\\n")
    const hasBgOverride = Boolean(props.bgColor && props.bgColor.trim())
    const hasTextOverride = Boolean(props.textColor && props.textColor.trim())
    const hasAccentOverride = Boolean(props.accentColor && props.accentColor.trim())
    const hasFontOverride = Boolean(props.fontFamily && props.fontFamily.trim())
    const selectedTree = React.useMemo(() => {
        if (containerWidth < 768 && preset.mobileTree) return preset.mobileTree
        return preset.desktopTree || null
    }, [containerWidth, preset.mobileTree, preset.desktopTree])
    const treeRootStyle = selectedTree && selectedTree.style ? sanitizeChromeStyle(selectedTree.style) || {} : {}
    const {
        height: _treeH,
        minHeight: _treeMinH,
        width: _treeW,
        ...restTreeRootStyle
    } = treeRootStyle

    const cssVars: Record<string, string | number> = {
        "--rf-bg": bgColor,
        "--rf-text": textColor,
        "--rf-muted": mutedTextColor,
        "--rf-heading": headingColor,
        "--rf-accent": accentColor,
        "--rf-border": borderColor,
        "--rf-cta-bg": ctaBgColor,
        "--rf-cta-text": ctaTextColor,
        "--rf-font": fontFamily,
        "--rf-heading-font": headingFontFamily,
        "--rf-font-size": fontSize + "px",
        "--rf-max-width": maxWidth + "px",
        "--rf-py": paddingY + "px",
        "--rf-px": paddingX + "px",
        "--rf-col-gap": columnGap + "px",
    }

    const overrideRules = [
        hasTextOverride ? ".readdy-footer, .readdy-footer-link { color: var(--rf-text) !important; }" : "",
        hasAccentOverride ? ".readdy-footer-link:hover { color: var(--rf-accent) !important; }" : "",
        hasFontOverride ? ".readdy-footer, .readdy-footer * { font-family: var(--rf-font) !important; }" : "",
    ].filter(Boolean).join("\\n")

    const baseStyleSheet = \`
.readdy-footer { box-sizing: border-box; }
.readdy-footer *, .readdy-footer *::before, .readdy-footer *::after { box-sizing: border-box; }
.readdy-footer ul, .readdy-footer ol, .readdy-footer p, .readdy-footer h1, .readdy-footer h2, .readdy-footer h3, .readdy-footer h4 { margin: 0; padding: 0; list-style: none; }
.readdy-footer button { background: transparent; border: 0; padding: 0; font: inherit; color: inherit; }
.readdy-footer-link { transition: color 0.2s ease, opacity 0.2s ease; }
.readdy-footer-link:hover { color: var(--rf-accent); opacity: 1; }
\${overrideRules}
\${combinedCustomCss}
\`

    const {
        height: _framerHeight,
        minHeight: _framerMinHeight,
        ...restPropsStyle
    } = (props.style || {}) as Record<string, any>

    if (selectedTree) {
        const treeCtx = {
            roleClassMap: FOOTER_ROLE_CLASS_MAP,
            hiddenRoles: {
                brand: !showBrand,
                contact: !showContact,
                columns: !showColumns,
                cta: !showCta,
                "bottom-bar": !showBottomBar,
            },
            linkClass: "readdy-footer-link",
            accentColor,
        }
        const treeChildren = Array.isArray(selectedTree.children) ? selectedTree.children : []
        return (
            <footer
                ref={rootRef}
                className="readdy-footer"
                style={{
                    ...cssVars,
                    ...restTreeRootStyle,
                    width: "100%",
                    height: "auto",
                    backgroundColor: hasBgOverride ? bgColor : (restTreeRootStyle.backgroundColor || bgColor),
                    color: hasTextOverride ? textColor : (restTreeRootStyle.color || textColor),
                    fontFamily: hasFontOverride ? fontFamily : (restTreeRootStyle.fontFamily || fontFamily),
                    fontSize: typeof props.fontSize === "number" && props.fontSize > 0 ? fontSize : (restTreeRootStyle.fontSize || fontSize),
                    ...restPropsStyle,
                }}
            >
                <style>{baseStyleSheet}</style>
                {treeChildren.map((child: any, idx: number) => renderChromeNode(child, "root-" + idx, treeCtx))}
            </footer>
        )
    }

    const hasBrandBlock = showBrand && Boolean(preset.brandLogoSrc || preset.brandName || preset.tagline || (showCta && buttons.length > 0))
    const hasContactBlock = showContact && contactLines.length > 0
    const hasQuickBlock = showColumns && quickLinks.length > 0

    return (
        <footer
            ref={rootRef}
            className="readdy-footer"
            style={{
                ...cssVars,
                width: "100%",
                height: "auto",
                backgroundColor: bgColor,
                color: textColor,
                fontFamily,
                fontSize,
                padding: paddingY + "px " + paddingX + "px",
                ...restPropsStyle,
            }}
        >
            <style>{baseStyleSheet}</style>
            <div
                className="readdy-footer-inner"
                style={{
                    width: "100%",
                    maxWidth,
                    margin: "0 auto",
                    display: "flex",
                    flexDirection: "column",
                    gap: 32,
                }}
            >
                {(hasBrandBlock || hasContactBlock || hasQuickBlock) ? (
                    <div
                        className="readdy-footer-top"
                        style={{
                            display: "flex",
                            flexDirection: isStacked ? "column" : "row",
                            alignItems: "flex-start",
                            justifyContent: "space-between",
                            gap: columnGap,
                        }}
                    >
                        {hasBrandBlock ? (
                            <div className="readdy-footer-brand" style={{ flex: isStacked ? "none" : "1.4", width: isStacked ? "100%" : undefined, display: "flex", flexDirection: "column", gap: 12 }}>
                                {(preset.brandLogoSrc || preset.brandName) ? (
                                    <a
                                        href={preset.brandHref || "/"}
                                        style={{ display: "inline-flex", alignItems: "center", gap: 10, color: headingColor, textDecoration: "none" }}
                                    >
                                        {preset.brandLogoSrc ? (
                                            <img
                                                src={preset.brandLogoSrc}
                                                alt={preset.brandName || "Logo"}
                                                style={{ height: Number(preset.brandLogoHeight) || 34, width: "auto", objectFit: "contain" }}
                                            />
                                        ) : null}
                                        {preset.brandName ? (
                                            <span style={{ fontFamily: headingFontFamily, fontSize: 18, fontWeight: 700, color: headingColor }}>
                                                {preset.brandName}
                                            </span>
                                        ) : null}
                                    </a>
                                ) : null}
                                {preset.tagline ? (
                                    <p style={{ margin: 0, color: mutedTextColor, lineHeight: 1.7, maxWidth: 448 }}>
                                        {preset.tagline}
                                    </p>
                                ) : null}
                                {showCta && buttons.length > 0 ? (
                                    <div className="readdy-footer-actions" style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 4 }}>
                                        {buttons.slice(0, 2).map((btn: any, idx: number) => {
                                            const primary = btn.variant !== "secondary"
                                            return (
                                                <a
                                                    key={(btn.label || "") + "-" + idx}
                                                    href={btn.href || "#"}
                                                    className="readdy-footer-cta"
                                                    style={{
                                                        display: "inline-flex",
                                                        alignItems: "center",
                                                        justifyContent: "center",
                                                        padding: "10px 18px",
                                                        borderRadius: 8,
                                                        backgroundColor: primary ? ctaBgColor : "transparent",
                                                        color: primary ? ctaTextColor : accentColor,
                                                        border: primary ? "none" : "1px solid " + accentColor,
                                                        textDecoration: "none",
                                                        fontWeight: 600,
                                                        fontSize: Math.max(13, fontSize),
                                                    }}
                                                >
                                                    {btn.label}
                                                </a>
                                            )
                                        })}
                                    </div>
                                ) : null}
                            </div>
                        ) : null}

                        {hasContactBlock ? (
                            <div className="readdy-footer-contact" style={{ flex: isStacked ? "none" : "1", width: isStacked ? "100%" : undefined, display: "flex", flexDirection: "column", gap: 8 }}>
                                {preset.contactTitle ? (
                                    <div style={{ fontFamily: headingFontFamily, fontWeight: 700, fontSize: Math.max(14, fontSize), color: headingColor, marginBottom: 4 }}>
                                        {preset.contactTitle}
                                    </div>
                                ) : null}
                                {contactLines.map((line: any, idx: number) =>
                                    line.href ? (
                                        <a
                                            key={(line.label || "") + "-" + idx}
                                            href={line.href}
                                            className="readdy-footer-link"
                                            style={{ color: mutedTextColor, textDecoration: "none", lineHeight: 1.6 }}
                                        >
                                            {line.label}
                                        </a>
                                    ) : (
                                        <span key={(line.label || "") + "-" + idx} style={{ color: mutedTextColor, lineHeight: 1.6 }}>
                                            {line.label}
                                        </span>
                                    )
                                )}
                            </div>
                        ) : null}

                        {hasQuickBlock ? (
                            <div className="readdy-footer-quick" style={{ flex: isStacked ? "none" : "0.8", width: isStacked ? "100%" : undefined, display: "flex", flexDirection: "column", gap: 8 }}>
                                {preset.quickTitle ? (
                                    <div style={{ fontFamily: headingFontFamily, fontWeight: 700, fontSize: Math.max(14, fontSize), color: headingColor, marginBottom: 4 }}>
                                        {preset.quickTitle}
                                    </div>
                                ) : null}
                                {quickLinks.map((link: any, idx: number) => (
                                    <a
                                        key={(link.label || "") + "-" + idx}
                                        href={link.href || "#"}
                                        className="readdy-footer-link"
                                        style={{ color: mutedTextColor, textDecoration: "none", lineHeight: 1.6 }}
                                    >
                                        {link.label}
                                    </a>
                                ))}
                            </div>
                        ) : null}
                    </div>
                ) : null}

                {showColumns && columns.length > 0 ? (
                    <div
                        className="readdy-footer-columns"
                        style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(" + colGridCount + ", minmax(0, 1fr))",
                            gap: "24px " + columnGap + "px",
                        }}
                    >
                        {columns.map((col: any, idx: number) => (
                            <div key={(col.title || "") + "-" + idx} className="readdy-footer-column" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                {col.title ? (
                                    <div style={{ fontFamily: headingFontFamily, fontWeight: 700, fontSize: Math.max(14, fontSize), color: headingColor, marginBottom: 4 }}>
                                        {col.title}
                                    </div>
                                ) : null}
                                {(Array.isArray(col.links) ? col.links : []).map((link: any, lIdx: number) =>
                                    link.href ? (
                                        <a
                                            key={(link.label || "") + "-" + lIdx}
                                            href={link.href}
                                            className="readdy-footer-link"
                                            style={{ color: mutedTextColor, textDecoration: "none", fontSize: Math.max(13, fontSize - 1), lineHeight: 1.6 }}
                                        >
                                            {link.label}
                                        </a>
                                    ) : (
                                        <span key={(link.label || "") + "-" + lIdx} style={{ color: mutedTextColor, fontSize: Math.max(13, fontSize - 1), lineHeight: 1.6 }}>
                                            {link.label}
                                        </span>
                                    )
                                )}
                            </div>
                        ))}
                    </div>
                ) : null}

                {showBottomBar && (preset.copyright || preset.company || legalLinks.length > 0) ? (
                    <div
                        className="readdy-footer-bottom"
                        style={{
                            borderTop: "1px solid " + borderColor,
                            paddingTop: 20,
                            display: "flex",
                            flexDirection: containerWidth < 640 ? "column" : "row",
                            alignItems: containerWidth < 640 ? "flex-start" : "center",
                            justifyContent: "space-between",
                            gap: 12,
                            fontSize: 12,
                            color: mutedTextColor,
                        }}
                    >
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
                            {preset.copyright ? <span>{preset.copyright}</span> : null}
                            {preset.company ? <span>{preset.company}</span> : null}
                        </div>
                        {legalLinks.length > 0 ? (
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
                                {legalLinks.map((link: any, idx: number) => (
                                    <a
                                        key={(link.label || "") + "-" + idx}
                                        href={link.href || "#"}
                                        className="readdy-footer-link"
                                        style={{ color: mutedTextColor, textDecoration: "none" }}
                                    >
                                        {link.label}
                                    </a>
                                ))}
                            </div>
                        ) : null}
                    </div>
                ) : null}
            </div>
        </footer>
    )
}

ReaddyFooter.defaultProps = {
    locale: "default",
    showBrand: "inherit",
    showContact: "inherit",
    showColumns: "inherit",
    showCta: "inherit",
    showBottomBar: "inherit",
    maxWidth: 0,
    paddingY: 0,
    paddingX: 0,
    columnGap: 0,
    bgColor: "",
    textColor: "",
    mutedTextColor: "",
    headingColor: "",
    accentColor: "",
    borderColor: "",
    fontFamily: "",
    fontSize: 0,
    customCss: "",
    configJson: "",
}

addPropertyControls(ReaddyFooter, {
    locale: { type: ControlType.String, title: "Locale" },
    showBrand: { type: ControlType.Enum, title: "Show Brand", options: ["inherit", "show", "hide"], optionTitles: ["Inherit", "Show", "Hide"] },
    showContact: { type: ControlType.Enum, title: "Show Contact", options: ["inherit", "show", "hide"], optionTitles: ["Inherit", "Show", "Hide"] },
    showColumns: { type: ControlType.Enum, title: "Show Columns", options: ["inherit", "show", "hide"], optionTitles: ["Inherit", "Show", "Hide"] },
    showCta: { type: ControlType.Enum, title: "Show CTA", options: ["inherit", "show", "hide"], optionTitles: ["Inherit", "Show", "Hide"] },
    showBottomBar: { type: ControlType.Enum, title: "Show Bottom Bar", options: ["inherit", "show", "hide"], optionTitles: ["Inherit", "Show", "Hide"] },
    maxWidth: { type: ControlType.Number, title: "Max Width", min: 0, max: 1920, step: 10 },
    paddingY: { type: ControlType.Number, title: "Padding Y", min: 0, max: 160, step: 4 },
    paddingX: { type: ControlType.Number, title: "Padding X", min: 0, max: 120, step: 2 },
    columnGap: { type: ControlType.Number, title: "Column Gap", min: 0, max: 96, step: 4 },
    bgColor: { type: ControlType.String, title: "Footer BG" },
    textColor: { type: ControlType.String, title: "Footer Text" },
    mutedTextColor: { type: ControlType.String, title: "Muted Text" },
    headingColor: { type: ControlType.String, title: "Heading Color" },
    accentColor: { type: ControlType.String, title: "Accent Color" },
    borderColor: { type: ControlType.String, title: "Border Color" },
    fontFamily: { type: ControlType.String, title: "Font Family" },
    fontSize: { type: ControlType.Number, title: "Font Size", min: 0, max: 24, step: 1 },
    customCss: { type: ControlType.String, title: "Custom CSS", displayTextArea: true },
    configJson: { type: ControlType.String, title: "Config JSON", displayTextArea: true },
})
`;
  return { filePath: "ReaddyFooter.tsx", source };
}

export const WIDGET_DISPLAY_NAMES: Record<WidgetSpec["kind"], string> = {
  accordion: "FAQ Accordion",
  carousel: "Hero Carousel",
  "mobile-menu": "Mobile Menu",
  "nav-dropdown": "Nav Dropdown",
  tabs: "Interactive Tabs",
  marquee: "Infinite Marquee",
  "state-switch": "Interactive Switcher",
  form: "Interactive Form",
  "card-slider": "Card Slider",
  embed: "Interactive Embed",
  navbar: "Site Navbar",
  footer: "Site Footer",
};

export const WIDGET_CONTROL_TITLES: Record<string, string | string[]> = {
  // Accordion
  itemsJson: ["Items JSON", "Menu Items JSON"],
  defaultOpenIndex: "Default Open",
  allowMultiple: "Allow Multiple",
  questionColor: "Question Color",
  activeQuestionColor: "Active Color",
  answerColor: "Answer Color",
  borderColor: "Border Color",
  fontFamily: ["Font Family", "Menu Font"],
  questionFontSize: "Question Size",
  answerFontSize: "Answer Size",
  // Carousel
  slidesJson: "Slides JSON",
  contrastOverlay: "Text Contrast",
  intervalSec: "Interval (s)",
  autoplay: "Autoplay",
  showDots: "Show Dots",
  dotColor: "Dot Color",
  activeDotColor: "Active Dot",
  objectFit: "Fit",
  // Mobile Menu
  linksJson: "Links JSON",
  ctaLabel: "CTA Label",
  ctaHref: "CTA Link",
  iconColor: "Icon Color",
  bgColor: ["Drawer BG", "Background", "Nav BG", "Footer BG"],
  textColor: ["Text Color", "Menu Text", "Nav Text", "Footer Text"],
  accentColor: ["Accent Color", "Nav Accent"],
  // Tabs / Marquee / State-Switch
  tabsJson: "Tabs JSON",
  statesJson: "States JSON",
  speedSec: "Speed (sec)",
  gap: "Item Gap",
  direction: "Direction",
  pauseOnHover: "Pause on Hover",
  itemHeight: "Image Height",
  layout: "Layout",
  align: "Tab Align",
  tabBg: "Tab Background",
  activeTabBg: "Active Tab Background",
  tabTextColor: "Tab Text Color",
  activeTabTextColor: "Active Tab Text",
  panelBg: ["Panel Background", "Menu Panel BG"],
  panelTextColor: "Menu Panel Text",
  triggerBg: ["Trigger Background", "Menu Trigger BG"],
  activeTriggerBg: "Active Trigger Background",
  triggerTextColor: "Trigger Text Color",
  activeTriggerText: "Active Trigger Text",
  activeTriggerTextColor: "Active Trigger Text",
  // Form
  fieldsJson: "Fields JSON",
  columns: "Columns",
  submitLabel: "Submit Label",
  successMessage: "Success Message",
  actionUrl: "Webhook / Action URL",
  mailtoEmail: "Recipient Email",
  inputBgColor: "Input Background",
  labelColor: "Label Color",
  buttonBgColor: "Button Background",
  buttonTextColor: "Button Text Color",
  borderRadius: ["Border Radius", "Menu Radius"],
  label: "Menu Label",
  fontSize: ["Menu Size", "Nav Font Size", "Font Size"],
  fontWeight: "Menu Weight",
  // Card Slider
  cardsJson: "Cards JSON",
  cardWidth: "Card Width",
  cardHeight: "Card Height",
  showArrows: "Show Arrows",
  arrowBg: "Arrow Background",
  arrowColor: "Arrow Color",
  arrowBorderColor: "Arrow Border",
  // Embed
  src: "Embed URL",
  title: "Title",
  // Shared Navbar / Footer
  locale: "Locale",
  showTopBar: "Show Top Bar",
  showDropdowns: "Show Dropdowns",
  showMobileMenu: "Show Mobile Menu",
  showCta: "Show CTA",
  showLangSwitcher: "Show Lang Switch",
  layoutStyle: "Nav Layout",
  mobileBreakpoint: "Mobile BP",
  height: "Nav Height",
  maxWidth: "Max Width",
  paddingX: "Padding X",
  paddingY: "Padding Y",
  columnGap: "Column Gap",
  navGap: "Nav Gap",
  backdropBlur: "Backdrop Blur",
  scrolledBgColor: "Scrolled BG",
  dropdownBg: "Dropdown BG",
  dropdownTextColor: "Dropdown Text",
  drawerBg: "Mobile Drawer BG",
  drawerTextColor: "Mobile Drawer Text",
  showBrand: "Show Brand",
  showContact: "Show Contact",
  showColumns: "Show Columns",
  showBottomBar: "Show Bottom Bar",
  mutedTextColor: "Muted Text",
  headingColor: "Heading Color",
  customCss: "Custom CSS",
  configJson: "Config JSON",
};

export const CODE_COMPONENTS: Record<WidgetSpec["kind"], CodeComponentBundle> = {
  accordion: { filePath: "ReaddyAccordion.tsx", source: ACCORDION_SOURCE },
  carousel: { filePath: "ReaddyCarousel.tsx", source: CAROUSEL_SOURCE },
  "mobile-menu": { filePath: "ReaddyMobileMenu.tsx", source: MOBILE_MENU_SOURCE },
  "nav-dropdown": { filePath: "ReaddyNavDropdown.tsx", source: NAV_DROPDOWN_SOURCE },
  tabs: { filePath: "ReaddyTabs.tsx", source: READDY_TABS_SOURCE },
  marquee: { filePath: "ReaddyMarquee.tsx", source: READDY_MARQUEE_SOURCE },
  "state-switch": { filePath: "ReaddyStateSwitch.tsx", source: READDY_STATE_SWITCH_SOURCE },
  form: { filePath: "ReaddyForm.tsx", source: READDY_FORM_SOURCE },
  "card-slider": { filePath: "ReaddyCardSlider.tsx", source: READDY_CARD_SLIDER_SOURCE },
  embed: { filePath: "ReaddyEmbed.tsx", source: READDY_EMBED_SOURCE },
  navbar: buildNavbarCodeComponent(),
  footer: buildFooterCodeComponent(),
};

export function buildCodeComponentForKind(
  kind: WidgetSpec["kind"],
  sharedChrome?: SharedChromePresets,
): CodeComponentBundle {
  if (kind === "navbar") return buildNavbarCodeComponent(sharedChrome?.navbar);
  if (kind === "footer") return buildFooterCodeComponent(sharedChrome?.footer);
  return CODE_COMPONENTS[kind];
}

export function widgetControlProps(widget: WidgetSpec): Record<string, string | number | boolean> {
  if (widget.kind === "navbar") {
    const locale = normalizeChromeLocale(widget.locale);
    return {
      locale,
      showTopBar: "inherit",
      showDropdowns: "inherit",
      showMobileMenu: "inherit",
      showCta: "inherit",
      showLangSwitcher: "inherit",
      layoutStyle: "inherit",
      mobileBreakpoint: 0,
      height: 0,
      maxWidth: 0,
      paddingX: 0,
      navGap: 0,
      backdropBlur: -1,
      bgColor: "",
      textColor: "",
      accentColor: "",
      dropdownBg: "",
      dropdownTextColor: "",
      drawerBg: "",
      drawerTextColor: "",
      fontFamily: "",
      fontSize: 0,
      customCss: "",
      configJson: widget.useSharedPreset ? "" : serializePresetJson(widget),
    };
  }
  if (widget.kind === "footer") {
    const locale = normalizeChromeLocale(widget.locale);
    return {
      locale,
      showBrand: "inherit",
      showContact: "inherit",
      showColumns: "inherit",
      showCta: "inherit",
      showBottomBar: "inherit",
      maxWidth: 0,
      paddingY: 0,
      paddingX: 0,
      columnGap: 0,
      bgColor: "",
      textColor: "",
      mutedTextColor: "",
      headingColor: "",
      accentColor: "",
      borderColor: "",
      fontFamily: "",
      fontSize: 0,
      customCss: "",
      configJson: widget.useSharedPreset ? "" : serializePresetJson(widget),
    };
  }
  if (widget.kind === "accordion") {
    return {
      itemsJson: JSON.stringify(widget.items),
      defaultOpenIndex: widget.defaultOpenIndex,
      allowMultiple: widget.allowMultiple ?? false,
      questionColor: widget.questionColor || "#2d2725",
      activeQuestionColor: widget.activeQuestionColor || "#ac2536",
      answerColor: widget.answerColor || "#5c534f",
      borderColor: widget.borderColor || "rgba(45, 39, 37, 0.14)",
      fontFamily: widget.fontFamily || "inherit",
      questionFontSize: widget.questionFontSize || 16,
      answerFontSize: widget.answerFontSize || 14,
    };
  }
  if (widget.kind === "carousel") {
    return {
      slidesJson: JSON.stringify(widget.slides),
      contrastOverlay: widget.contrastOverlay === true,
      intervalSec: widget.intervalSec ?? 5,
      autoplay: widget.autoplay ?? true,
      showDots: widget.showDots ?? true,
      dotColor: widget.dotColor || "rgba(255, 255, 255, 0.45)",
      activeDotColor: widget.activeDotColor || "#ffffff",
      objectFit: widget.objectFit === "contain" ? "contain" : "cover",
    };
  }
  if (widget.kind === "tabs") {
    return {
      tabsJson: JSON.stringify(widget.tabs),
      layout: widget.layout || "horizontal",
      align: widget.align || "left",
      tabBg: widget.tabBg || "transparent",
      activeTabBg: widget.activeTabBg || "#2d2725",
      tabTextColor: widget.tabTextColor || "#5c534e",
      activeTabTextColor: widget.activeTabTextColor || "#ffffff",
      borderColor: widget.borderColor || "rgba(45, 39, 37, 0.14)",
      panelBg: widget.panelBg || "transparent",
      fontFamily: widget.fontFamily || "inherit",
    };
  }
  if (widget.kind === "marquee") {
    return {
      itemsJson: JSON.stringify(widget.items),
      speedSec: widget.speedSec ?? 28,
      gap: widget.gap ?? 36,
      direction: widget.direction || "left",
      pauseOnHover: widget.pauseOnHover ?? true,
      bgColor: widget.bgColor || "transparent",
      textColor: widget.textColor || "#2d2725",
      accentColor: widget.accentColor || "#7a706b",
      borderColor: widget.borderColor || "transparent",
      fontFamily: widget.fontFamily || "inherit",
      itemHeight: widget.itemHeight ?? 40,
    };
  }
  if (widget.kind === "state-switch") {
    return {
      statesJson: JSON.stringify(widget.states),
      triggerBg: widget.triggerBg || "transparent",
      activeTriggerBg: widget.activeTriggerBg || "#2d2725",
      triggerTextColor: widget.triggerTextColor || "#5c534e",
      activeTriggerTextColor: widget.activeTriggerTextColor || "#ffffff",
      borderColor: widget.borderColor || "rgba(45, 39, 37, 0.14)",
      bgColor: widget.bgColor || "transparent",
      fontFamily: widget.fontFamily || "inherit",
    };
  }
  if (widget.kind === "form") {
    return {
      fieldsJson: JSON.stringify(widget.fields),
      columns: widget.columns ?? 1,
      submitLabel: widget.submitLabel || "送出表單",
      successMessage: widget.successMessage || "感謝您的提交，我們會盡快與您聯絡。",
      actionUrl: widget.actionUrl || "",
      mailtoEmail: widget.mailtoEmail || "",
      bgColor: widget.bgColor || "transparent",
      inputBgColor: widget.inputBgColor || "#ffffff",
      textColor: widget.textColor || "#2d2725",
      labelColor: widget.labelColor || "#5c534e",
      borderColor: widget.borderColor || "rgba(45, 39, 37, 0.18)",
      buttonBgColor: widget.buttonBgColor || "#2d2725",
      buttonTextColor: widget.buttonTextColor || "#ffffff",
      borderRadius: widget.borderRadius ?? 8,
      fontFamily: widget.fontFamily || "inherit",
    };
  }
  if (widget.kind === "card-slider") {
    return {
      cardsJson: JSON.stringify(widget.cards),
      cardWidth: widget.cardWidth ?? 340,
      cardHeight: widget.cardHeight ?? 420,
      gap: widget.gap ?? 20,
      borderRadius: widget.borderRadius ?? 16,
      showArrows: widget.showArrows ?? true,
      arrowBg: widget.arrowBg || "rgba(255, 255, 255, 0.08)",
      arrowColor: widget.arrowColor || "#ffffff",
      arrowBorderColor: widget.arrowBorderColor || "rgba(255, 255, 255, 0.16)",
      accentColor: widget.accentColor || "#c83846",
      fontFamily: widget.fontFamily || "inherit",
    };
  }
  if (widget.kind === "nav-dropdown") {
    return {
      label: widget.label,
      itemsJson: JSON.stringify(widget.items),
      textColor: widget.textColor || "#ffffff",
      triggerBg: widget.triggerBg || "transparent",
      panelBg: widget.panelBg || "#161616",
      panelTextColor: widget.panelTextColor || "#ffffff",
      fontFamily: widget.fontFamily || "inherit",
      fontSize: widget.fontSize || 15,
      fontWeight: widget.fontWeight || 500,
      borderRadius: widget.borderRadius ?? 0,
    };
  }
  if (widget.kind === "embed") {
    return {
      src: widget.src,
      title: widget.title || "Google Maps",
      borderRadius: widget.borderRadius ?? 16,
      borderColor: widget.borderColor || "rgba(45, 39, 37, 0.12)",
      bgColor: widget.bgColor || "#f5f0eb",
    };
  }
  return {
    linksJson: JSON.stringify(widget.links),
    ctaLabel: widget.ctaLabel || "",
    ctaHref: widget.ctaHref || "",
    iconColor: widget.iconColor || "#2d2725",
    bgColor: widget.bgColor || "#fdf9f6",
    textColor: widget.textColor || "#2d2725",
    accentColor: widget.accentColor || "#ac2536",
    fontFamily: widget.fontFamily || "inherit",
  };
}
