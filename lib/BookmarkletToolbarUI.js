// ==UserScript==
// @name         Bookmarklet Toolbar UI
// @namespace    https://musicbrainz.org/user/chaban
// @version      1.0.0
// @description  Shadow DOM UI components for Site Bookmarklet Toolbar.
// @author       chaban
// @license      MIT
// ==/UserScript==

const BookmarkletToolbarUI = (() => {
    'use strict';

    const Core =
        typeof BookmarkletToolbarCore !== 'undefined'
            ? BookmarkletToolbarCore
            : typeof require === 'function'
              ? require('./BookmarkletToolbarCore.js')
              : null;

    const Adapters =
        typeof BookmarkletToolbarAdapters !== 'undefined'
            ? BookmarkletToolbarAdapters
            : typeof require === 'function'
              ? (() => {
                    try {
                        return require('./BookmarkletToolbarAdapters.js');
                    } catch {
                        return null;
                    }
                })()
              : null;

    const DEFAULT_DRAG_HINT =
        'Drag to reorder or drop into folders • Click folder to open';
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const DRAG_THRESHOLD_PX = 6;
    const HOVER_COLLAPSE_DELAY_MS = 400;
    const FOLDER_HOVER_INTENT_MS = 120;
    const FOLDER_CLOSE_GRACE_MS = 250;
    const DOCK_SNAP_LABELS = Object.freeze({
        'top-left': 'Top Left',
        'top-center': 'Top Center',
        'top-right': 'Top Right',
        'bottom-left': 'Bottom Left',
        'bottom-center': 'Bottom Center',
        'bottom-right': 'Bottom Right',
    });
    const DOCK_POSITION_STYLES = Object.freeze({
        'top-left': { top: '16px', right: '', bottom: '', left: '16px', transform: '', width: '' },
        'top-center': {
            top: '16px',
            right: '',
            bottom: '',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'max-content',
        },
        'top-right': { top: '16px', right: '16px', bottom: '', left: '', transform: '', width: '' },
        'bottom-left': { top: '', right: '', bottom: '16px', left: '16px', transform: '', width: '' },
        'bottom-center': {
            top: '',
            right: '',
            bottom: '16px',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'max-content',
        },
        'bottom-right': { top: '', right: '16px', bottom: '16px', left: '', transform: '', width: '' },
    });

    function createSvgElement(doc, tag) {
        if (typeof doc.createElementNS === 'function') {
            return doc.createElementNS(SVG_NS, tag);
        }
        return doc.createElement(tag);
    }

    function createBookmarkBoltSvg(doc) {
        const svg = createSvgElement(doc, 'svg');
        svg.setAttribute('viewBox', '0 0 16 16');
        svg.setAttribute('width', '16');
        svg.setAttribute('height', '16');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('class', 'bt-dock-bolt-icon');

        const ribbon = createSvgElement(doc, 'path');
        ribbon.setAttribute(
            'd',
            'M3.5 1.75A1.25 1.25 0 0 1 4.75.5h6.5a1.25 1.25 0 0 1 1.25 1.25v12.6a.4.4 0 0 1-.66.31L8 11.4l-3.84 3.26a.4.4 0 0 1-.66-.31V1.75Z'
        );
        ribbon.setAttribute('fill', 'rgba(168, 85, 247, 0.22)');
        ribbon.setAttribute('stroke', '#d8b4fe');
        ribbon.setAttribute('stroke-width', '1.35');
        ribbon.setAttribute('stroke-linejoin', 'round');

        const bolt = createSvgElement(doc, 'path');
        bolt.setAttribute('d', 'M8.6 3.1 6.1 7.2h2.1l-.8 3.2 2.9-4.3H8.2l.4-3Z');
        bolt.setAttribute('fill', '#fde047');

        svg.append(ribbon, bolt);
        return svg;
    }

    function createIconSvg(doc, kind, { size = 14, className = '' } = {}) {
        const svg = createSvgElement(doc, 'svg');
        svg.setAttribute('viewBox', '0 0 16 16');
        svg.setAttribute('width', String(size));
        svg.setAttribute('height', String(size));
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute(
            'class',
            `bt-action-svg bt-icon-svg bt-icon-${kind}${className ? ` ${className}` : ''}`
        );

        const addPath = (d, extraAttrs = null) => {
            const p = createSvgElement(doc, 'path');
            p.setAttribute('d', d);
            if (extraAttrs) {
                for (const [k, v] of Object.entries(extraAttrs)) {
                    p.setAttribute(k, v);
                }
            }
            svg.appendChild(p);
            return p;
        };
        const addCircle = (cx, cy, r, extraAttrs = null) => {
            const c = createSvgElement(doc, 'circle');
            c.setAttribute('cx', String(cx));
            c.setAttribute('cy', String(cy));
            c.setAttribute('r', String(r));
            if (extraAttrs) {
                for (const [k, v] of Object.entries(extraAttrs)) {
                    c.setAttribute(k, v);
                }
            }
            svg.appendChild(c);
            return c;
        };

        if (kind === 'grip') {
            svg.setAttribute('fill', 'currentColor');
            for (const cy of [4, 8, 12]) {
                addCircle(5.75, cy, 1.15);
                addCircle(10.25, cy, 1.15);
            }
            return svg;
        }

        const strokeWidth =
            kind === 'settings'
                ? '1.35'
                : kind === 'star' || kind === 'globe' || kind === 'command'
                  ? '1.5'
                  : kind === 'check' ||
                      kind === 'close' ||
                      kind === 'plus' ||
                      kind === 'chevron-down' ||
                      kind === 'chevron-right' ||
                      kind === 'arrow-left'
                    ? '1.8'
                    : '1.6';
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', strokeWidth);
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');

        if (kind === 'edit') {
            addPath('M11.5 2.5a1.5 1.5 0 0 1 2.1 2.1L5.4 12.8 2.5 13.5l.7-2.9 8.3-8.1Z');
        } else if (kind === 'trash') {
            addPath('M2.5 4.2h11');
            addPath('M5.8 4.2V2.8a1 1 0 0 1 1-1h2.4a1 1 0 0 1 1 1v1.4');
            addPath('M4 4.2l.6 9a1.2 1.2 0 0 0 1.2 1.1h4.4a1.2 1.2 0 0 0 1.2-1.1l.6-9');
            addPath('M6.6 7v4.3');
            addPath('M9.4 7v4.3');
        } else if (kind === 'info') {
            addCircle(8, 8, 6);
            addPath('M8 7.5v3.5');
            addCircle(8, 5.2, 0.75, { fill: 'currentColor', stroke: 'none' });
        } else if (kind === 'star') {
            addPath(
                'M8 1.8l1.9 3.85 4.25.62-3.08 3 .73 4.23L8 11.5l-3.8 2 .73-4.23-3.08-3 4.25-.62L8 1.8Z',
                { class: 'bt-star-path' }
            );
        } else if (kind === 'folder') {
            addPath(
                'M2 4.2A1.2 1.2 0 0 1 3.2 3h2.9l1.4 1.6h5.3A1.2 1.2 0 0 1 14 5.8v6A1.2 1.2 0 0 1 12.8 13H3.2A1.2 1.2 0 0 1 2 11.8V4.2Z'
            );
        } else if (kind === 'settings') {
            addCircle(8, 8, 2.2);
            addPath(
                'M6.96 3.36L7.18 1.75Q8 1.58 8.82 1.75L9.04 3.36Q9.79 3.69 10.54 3.99L11.84 3.01Q12.54 3.46 12.99 4.16L12.01 5.46Q12.31 6.21 12.64 6.96L14.25 7.18Q14.42 8 14.25 8.82L12.64 9.04Q12.31 9.79 12.01 10.54L12.99 11.84Q12.54 12.54 11.84 12.99L10.54 12.01Q9.79 12.31 9.04 12.64L8.82 14.25Q8 14.42 7.18 14.25L6.96 12.64Q6.21 12.31 5.46 12.01L4.16 12.99Q3.46 12.54 3.01 11.84L3.99 10.54Q3.69 9.79 3.36 9.04L1.75 8.82Q1.58 8 1.75 7.18L3.36 6.96Q3.69 6.21 3.99 5.46L3.01 4.16Q3.46 3.46 4.16 3.01L5.46 3.99Q6.21 3.69 6.96 3.36Z',
                { class: 'bt-gear-teeth' }
            );
        } else if (kind === 'globe') {
            addCircle(8, 8, 6);
            addPath('M2 8h12');
            addPath('M8 2a9.5 9.5 0 0 1 2.4 6A9.5 9.5 0 0 1 8 14a9.5 9.5 0 0 1-2.4-6A9.5 9.5 0 0 1 8 2Z');
        } else if (kind === 'check') {
            addPath('M3.2 8.4l3.1 3.1 6.5-6.8');
        } else if (kind === 'warning') {
            addPath(
                'M7.1 2.5 1.8 12a1 1 0 0 0 .88 1.5h10.64a1 1 0 0 0 .88-1.5L8.9 2.5a1 1 0 0 0-1.8 0Z'
            );
            addPath('M8 6.2v3.1');
            addCircle(8, 11.4, 0.65, { fill: 'currentColor', stroke: 'none' });
        } else if (kind === 'code') {
            addPath('M5.2 4.5 1.8 8l3.4 3.5');
            addPath('M10.8 4.5 14.2 8l-3.4 3.5');
            addPath('M9.2 3.2 6.8 12.8');
        } else if (kind === 'close') {
            addPath('M4 4l8 8');
            addPath('M12 4l-8 8');
        } else if (kind === 'help') {
            addCircle(8, 8, 6);
            addPath('M6.2 6.2a1.85 1.85 0 0 1 3.55.6c0 1.25-1.75 1.55-1.75 2.55');
            addCircle(8, 11.5, 0.65, { fill: 'currentColor', stroke: 'none' });
        } else if (kind === 'command') {
            addPath('M6 6h4v4H6V6Z');
            addPath('M6 6V4.25a1.75 1.75 0 1 0-1.75 1.75H6Z');
            addPath('M10 6V4.25a1.75 1.75 0 1 1 1.75 1.75H10Z');
            addPath('M6 10v1.75a1.75 1.75 0 1 1-1.75-1.75H6Z');
            addPath('M10 10v1.75a1.75 1.75 0 1 0 1.75-1.75H10Z');
        } else if (kind === 'chevron-down') {
            addPath('M4.2 6.1 8 9.9l3.8-3.8');
        } else if (kind === 'chevron-right') {
            addPath('M6.1 4.2 9.9 8l-3.8 3.8');
        } else if (kind === 'arrow-left') {
            addPath('M12.5 8H3.8');
            addPath('M7.5 4.2 3.8 8l3.7 3.8');
        } else if (kind === 'external-link') {
            addPath('M10 2.5h3.5V6');
            addPath('M7.2 8.8 13.5 2.5');
            addPath('M12.5 9.2v3.1a1.2 1.2 0 0 1-1.2 1.2H3.7a1.2 1.2 0 0 1-1.2-1.2V4.7a1.2 1.2 0 0 1 1.2-1.2h3.1');
        } else if (kind === 'plus') {
            addPath('M8 3.2v9.6');
            addPath('M3.2 8h9.6');
        }
        return svg;
    }

    function createActionIconSvg(doc, kind) {
        return createIconSvg(doc, kind, { size: 14 });
    }

    function setIconLabel(el, doc, iconKind, text, { size = 13, iconPos = 'left', iconClass = '' } = {}) {
        clearNode(el);
        const icon = createIconSvg(doc, iconKind, { size, className: iconClass });
        if (iconPos === 'right') {
            if (text) {
                el.append(text);
            }
            el.appendChild(icon);
        } else {
            el.appendChild(icon);
            if (text) {
                el.append(text);
            }
        }
        return el;
    }

    function applyDockPosition(hostEl, snapZone, dragOffset = null) {
        if (!hostEl) {
            return;
        }
        const zone = DOCK_POSITION_STYLES[snapZone] ? snapZone : 'bottom-center';
        const anchor = DOCK_POSITION_STYLES[zone];
        if (!hostEl.style || typeof hostEl.style !== 'object') {
            hostEl.style = {};
        }
        if (typeof hostEl.setAttribute === 'function') {
            hostEl.setAttribute('data-snap-zone', zone);
        }
        if (hostEl.dataset) {
            hostEl.dataset.snapZone = zone;
        }

        let transform = anchor.transform;
        if (dragOffset) {
            const dx = Math.round(dragOffset.dx || 0);
            const dy = Math.round(dragOffset.dy || 0);
            transform = zone.endsWith('-center')
                ? `translate(calc(-50% + ${dx}px), ${dy}px)`
                : `translate(${dx}px, ${dy}px)`;
        }

        const props = {
            position: 'fixed',
            zIndex: '2147483640',
            maxWidth: 'calc(100vw - 24px)',
            top: anchor.top,
            right: anchor.right,
            bottom: anchor.bottom,
            left: anchor.left,
            width: anchor.width,
            transform,
        };
        for (const [k, v] of Object.entries(props)) {
            hostEl.style[k] = v;
        }
    }

    function resolveViewportDimensions(win, doc, defaultWidth = 1280, defaultHeight = 720) {
        const widths = [
            Number(win?.innerWidth) || 0,
            Number(doc?.documentElement?.clientWidth) || 0,
            Number(win?.visualViewport?.width) || 0,
        ].filter((n) => n > 0);
        const heights = [
            Number(win?.innerHeight) || 0,
            Number(doc?.documentElement?.clientHeight) || 0,
            Number(win?.visualViewport?.height) || 0,
        ].filter((n) => n > 0);
        return {
            vw: widths.length > 0 ? Math.min(...widths) : defaultWidth,
            vh: heights.length > 0 ? Math.min(...heights) : defaultHeight,
        };
    }

    function resolveNearestSnapZone(win, doc, clientX, clientY) {
        const { vw, vh } = resolveViewportDimensions(win, doc, 1280, 720);
        const row = clientY < vh / 2 ? 'top' : 'bottom';
        const col = clientX < vw / 3 ? 'left' : clientX > (vw * 2) / 3 ? 'right' : 'center';
        return `${row}-${col}`;
    }

    function getDropdownClasses(snapZone, orientation = 'horizontal') {
        const zone = DOCK_POSITION_STYLES[snapZone] ? snapZone : 'bottom-center';
        if (orientation === 'vertical' && !zone.endsWith('-center')) {
            const side = zone.endsWith('-right')
                ? 'bt-dropdown-side-left'
                : 'bt-dropdown-side-right';
            const vert = zone.startsWith('bottom-')
                ? 'bt-dropdown-side-bottom'
                : 'bt-dropdown-side-top';
            return `bt-dropdown bt-dropdown-vertical ${side} ${vert}`;
        }
        const horiz = zone.endsWith('-right')
            ? 'bt-dropdown-right'
            : zone.endsWith('-center')
              ? 'bt-dropdown-center'
              : 'bt-dropdown-left';
        return zone.startsWith('top-')
            ? `bt-dropdown ${horiz}`
            : `bt-dropdown bt-dropdown-up ${horiz}`;
    }

    function clampDropdownToViewport(menu, win, doc) {
        if (!menu || typeof menu.getBoundingClientRect !== 'function') {
            return;
        }
        const rect = menu.getBoundingClientRect();
        const { vw, vh } = resolveViewportDimensions(win, doc, 0, 0);
        if (!rect || typeof rect.right !== 'number' || rect.width <= 0 || vw <= 0) {
            return;
        }
        let deltaX = 0;
        if (rect.right > vw - 8) {
            deltaX = vw - 8 - rect.right;
        }
        if (rect.left + deltaX < 8) {
            deltaX = 8 - rect.left;
        }
        if (deltaX !== 0) {
            const snappedX = deltaX < 0 ? Math.floor(deltaX) : Math.ceil(deltaX);
            if (
                menu.classList?.contains('bt-dropdown-right') ||
                menu.classList?.contains('bt-dropdown-side-left')
            ) {
                menu.style.marginLeft = '';
                menu.style.marginRight = `${-snappedX}px`;
            } else {
                menu.style.marginRight = '';
                menu.style.marginLeft = `${snappedX}px`;
            }
        }
        if (
            menu.classList?.contains('bt-dropdown-vertical') &&
            vh > 0 &&
            rect.height > 0 &&
            typeof rect.top === 'number' &&
            typeof rect.bottom === 'number'
        ) {
            let deltaY = 0;
            if (rect.bottom > vh - 8) {
                deltaY = vh - 8 - rect.bottom;
            }
            if (rect.top + deltaY < 8) {
                deltaY = 8 - rect.top;
            }
            if (deltaY !== 0) {
                const snappedY = deltaY < 0 ? Math.floor(deltaY) : Math.ceil(deltaY);
                if (menu.classList?.contains('bt-dropdown-side-bottom')) {
                    menu.style.marginTop = '';
                    menu.style.marginBottom = `${-snappedY}px`;
                } else {
                    menu.style.marginBottom = '';
                    menu.style.marginTop = `${snappedY}px`;
                }
            }
        }
    }

    function positionPopoverInViewport(popEl, triggerEl, win = null, doc = null, opts = null) {
        if (!popEl || !triggerEl || !popEl.style) {
            return;
        }
        const resolvedDoc =
            doc ||
            popEl.ownerDocument ||
            triggerEl.ownerDocument ||
            (typeof document !== 'undefined' ? document : null);
        const resolvedWin =
            win ||
            (resolvedDoc && resolvedDoc.defaultView) ||
            (typeof window !== 'undefined' ? window : null);

        const vw =
            Number(resolvedDoc?.documentElement?.clientWidth) ||
            Number(resolvedWin?.innerWidth) ||
            800;
        const vh =
            Number(resolvedDoc?.documentElement?.clientHeight) ||
            Number(resolvedWin?.innerHeight) ||
            600;

        const triggerRect =
            typeof triggerEl.getBoundingClientRect === 'function'
                ? triggerEl.getBoundingClientRect()
                : null;
        popEl.style.maxHeight = '';
        const popRect =
            typeof popEl.getBoundingClientRect === 'function'
                ? popEl.getBoundingClientRect()
                : null;

        const isSearchHelp = Boolean(popEl.classList?.contains('bt-search-help-popover'));
        const defaultWidth = isSearchHelp
            ? 420
            : popEl.classList?.contains('bt-pack-popover')
              ? 320
              : 288;
        const popWidth = Number(popRect?.width) > 0 ? Number(popRect.width) : defaultWidth;
        const popHeight = Number(popRect?.height) > 0 ? Number(popRect.height) : 180;

        const triggerTop = Number(triggerRect?.top) || 0;
        const triggerLeft = Number(triggerRect?.left) || 0;
        const triggerWidth = Number(triggerRect?.width) || 0;
        const triggerRight =
            typeof triggerRect?.right === 'number'
                ? triggerRect.right
                : triggerLeft + triggerWidth;
        const triggerHeight = Number(triggerRect?.height) || 0;
        const triggerBottom =
            typeof triggerRect?.bottom === 'number'
                ? triggerRect.bottom
                : triggerTop + triggerHeight;

        const modalEl =
            typeof triggerEl.closest === 'function' ? triggerEl.closest('.bt-modal') : null;
        const modalRect =
            modalEl && typeof modalEl.getBoundingClientRect === 'function'
                ? modalEl.getBoundingClientRect()
                : null;
        const boundLeft =
            modalRect && Number(modalRect.width) > 0
                ? Math.max(8, Number(modalRect.left) + 8)
                : 8;
        const boundRight =
            modalRect && Number(modalRect.width) > 0
                ? Math.min(vw - 8, Number(modalRect.right) - 8)
                : vw - 8;

        const placeBelow =
            triggerBottom + 6 + popHeight <= vh - 8 ||
            triggerTop < vh - triggerBottom;

        const top = placeBelow
            ? Math.max(8, triggerBottom + 6)
            : Math.max(8, triggerTop - popHeight - 6);
        const availHeight = placeBelow
            ? Math.max(120, vh - top - 8)
            : Math.max(120, triggerTop - 14);
        const maxHeight = Math.min(isSearchHelp ? 440 : 320, availHeight);

        const preferRight =
            opts?.align === 'right' || triggerLeft + popWidth > boundRight;
        const preferredLeft = preferRight ? triggerRight - popWidth : triggerLeft;
        const left = Math.min(
            Math.max(boundLeft, preferredLeft),
            Math.max(boundLeft, boundRight - popWidth)
        );

        popEl.style.left = `${Math.round(left)}px`;
        popEl.style.top = `${Math.round(top)}px`;
        popEl.style.maxHeight = `${Math.round(maxHeight)}px`;
    }

    function clearNode(el) {
        if (!el) {
            return;
        }
        if (typeof el.replaceChildren === 'function') {
            el.replaceChildren();
            return;
        }
        while (el.firstChild) {
            el.removeChild(el.firstChild);
        }
    }

    function getCurrentOriginPattern(url) {
        if (typeof url === 'string' && url) {
            try {
                const parsed = new URL(url);
                if (
                    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
                    parsed.host
                ) {
                    const candidate = `*://${parsed.host}/*`;
                    if (!Core || Core.isValidMatchPattern(candidate)) {
                        return candidate;
                    }
                }
            } catch {
                // Fall back to all sites
            }
        }
        return '*://*/*';
    }

    function getSiteBrand(url) {
        if (typeof url === 'string' && url) {
            try {
                return new URL(url).hostname || url;
            } catch {
                return url;
            }
        }
        return 'current site';
    }

    function buildStyles() {
        return `
:host {
    all: initial;
    color-scheme: light;
    --bt-bg: #ffffff;
    --bt-card: #ffffff;
    --bt-content: #f8fafc;
    --bt-fg: #0f172a;
    --bt-muted: #64748b;
    --bt-border: #e2e8f0;
    --bt-primary: #7c3aed;
    --bt-primary-hover: #6d28d9;
    --bt-primary-fg: #ffffff;
    --bt-hover-bg: #f1f5f9;
    --bt-link: #6d28d9;
    --bt-amber: #d97706;
    --bt-amber-bg: #fffbeb;
    --bt-amber-fg: #92400e;
    --bt-danger: #dc2626;
    --bt-danger-hover: #b91c1c;
    --bt-danger-fg: #ffffff;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 12px;
    line-height: 1.4;
    color: var(--bt-fg);
    box-sizing: border-box;
}

@media (prefers-color-scheme: dark) {
    :host {
        color-scheme: dark;
        --bt-bg: #0f172a;
        --bt-card: #1e293b;
        --bt-content: #111827;
        --bt-fg: #f8fafc;
        --bt-muted: #94a3b8;
        --bt-border: #334155;
        --bt-primary: #8b5cf6;
        --bt-primary-hover: #7c3aed;
        --bt-primary-fg: #ffffff;
        --bt-hover-bg: #334155;
        --bt-link: #a78bfa;
        --bt-amber: #f59e0b;
        --bt-amber-bg: rgba(245, 158, 11, 0.15);
        --bt-amber-fg: #fcd34d;
    }
}

:host(#userjs-bt-overlay-host) {
    position: fixed;
    inset: 0;
    z-index: 2147483645;
    pointer-events: none;
}

:host([data-snap-zone]) {
    position: fixed;
    z-index: 2147483640;
    max-width: calc(100vw - 24px);
}

:host([data-snap-zone="top-left"]) {
    top: 16px;
    left: 16px;
    right: auto;
    bottom: auto;
    transform: none;
}

:host([data-snap-zone="top-center"]) {
    top: 16px;
    left: 50%;
    right: auto;
    bottom: auto;
    width: max-content;
    transform: translateX(-50%);
}

:host([data-snap-zone="top-right"]) {
    top: 16px;
    right: 16px;
    left: auto;
    bottom: auto;
    transform: none;
}

:host([data-snap-zone="bottom-left"]) {
    bottom: 16px;
    left: 16px;
    top: auto;
    right: auto;
    transform: none;
}

:host([data-snap-zone="bottom-center"]) {
    bottom: 16px;
    left: 50%;
    right: auto;
    top: auto;
    width: max-content;
    transform: translateX(-50%);
}

:host([data-snap-zone="bottom-right"]) {
    bottom: 16px;
    right: 16px;
    top: auto;
    left: auto;
    transform: none;
}

*, *::before, *::after {
    box-sizing: border-box;
}

.hidden {
    display: none !important;
}

button, input, textarea {
    font-family: inherit;
    font-size: 12px;
    color: inherit;
}

/* Floating Collapsible Dock */
.bt-toolbar-dock {
    position: relative;
    display: inline-flex;
    align-items: center;
    flex-wrap: nowrap;
    max-width: calc(100vw - 24px);
    gap: 6px;
    background: #111827;
    color: #f3f4f6;
    border: 1px solid #374151;
    border-radius: 9999px;
    padding: 4px;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
}

.bt-toolbar-dock:not(.bt-toolbar-dock-collapsed)::before {
    content: "";
    position: absolute;
    inset: -12px;
    background: transparent;
    pointer-events: auto;
    z-index: -1;
}

.bt-toolbar-dock.bt-dock-center {
    position: relative;
    background: transparent;
    border: none;
    border-radius: 0;
    padding: 0;
    box-shadow: none;
    gap: 0;
}

.bt-dock-anchor-pill {
    display: inline-flex;
    align-items: center;
    background: #111827;
    color: #f3f4f6;
    border: 1px solid #374151;
    border-radius: 9999px;
    padding: 4px;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
}

.bt-dock-items-bar {
    position: fixed;
    left: 50%;
    translate: -50% 0;
    display: inline-flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 6px;
    width: max-content;
    max-width: calc(100vw - 24px);
    background: #111827;
    color: #f3f4f6;
    border: 1px solid #374151;
    border-radius: 9999px;
    padding: 4px 6px;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
    z-index: 1;
}

.bt-dock-bottom-center .bt-dock-items-bar {
    bottom: calc(100% + 6px);
}

.bt-dock-top-center .bt-dock-items-bar {
    top: calc(100% + 6px);
}

.bt-dock-bottom-center .bt-dock-items-bar::after,
.bt-dock-top-center .bt-dock-items-bar::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    height: 10px;
    background: transparent;
    pointer-events: auto;
}

.bt-dock-bottom-center .bt-dock-items-bar::after {
    top: 100%;
}

.bt-dock-top-center .bt-dock-items-bar::before {
    bottom: 100%;
}

.bt-toolbar-dock.bt-dock-vertical {
    flex-direction: column;
    align-items: stretch;
    max-height: calc(100vh - 32px);
    max-height: calc(100dvh - 32px);
}

.bt-toolbar-dock.bt-dock-vertical:not(.bt-toolbar-dock-collapsed) {
    border-radius: 14px;
}

.bt-dock-header {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    flex-shrink: 0;
}

.bt-dock-header-start {
    justify-content: flex-start;
}

.bt-dock-header-end {
    justify-content: flex-end;
}

.bt-dock-vertical-list {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    width: 100%;
    max-width: min(220px, calc(100vw - 32px));
}

.bt-dock-vertical-list .bt-btn-dark {
    display: block;
    width: 100%;
    line-height: 24px;
    text-align: left;
    overflow: hidden;
    text-overflow: ellipsis;
}

.bt-dock-vertical-list .bt-folder-wrap,
.bt-dock-vertical-list .bt-overflow-wrap {
    width: 100%;
    display: flex;
}

.bt-dock-handle {
    touch-action: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-width: 28px;
    height: 26px;
    min-height: 26px;
    padding: 0 6px;
    border-radius: 9999px;
    border: 1px solid transparent;
    background: rgba(255, 255, 255, 0.06);
    color: #e9d5ff;
    cursor: grab;
    flex-shrink: 0;
    -webkit-user-select: none;
    user-select: none;
    transition: background-color 140ms ease, border-color 140ms ease;
}

@media (hover: hover) {
    .bt-dock-handle:hover {
        background: rgba(168, 85, 247, 0.2);
        border-color: rgba(192, 132, 252, 0.4);
    }
}

.bt-dock-handle-dragging {
    cursor: grabbing;
}

.bt-dock-bolt-icon {
    display: block;
    flex-shrink: 0;
    pointer-events: none;
}

.bt-dock-snap-overlay {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 2147483644;
    background: rgba(15, 23, 42, 0.14);
}

.bt-dock-snap-zone {
    position: fixed;
    width: 112px;
    height: 40px;
    border-radius: 9999px;
    border: 2px dashed rgba(139, 92, 246, 0.65);
    background: rgba(17, 24, 39, 0.45);
    color: #e9d5ff;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 600;
    transition: transform 100ms ease, background 100ms ease, border-color 100ms ease;
}

.bt-dock-snap-zone[data-snap-zone="top-left"] {
    top: 16px;
    left: 16px;
}

.bt-dock-snap-zone[data-snap-zone="top-center"] {
    top: 16px;
    left: 50%;
    transform: translateX(-50%);
}

.bt-dock-snap-zone[data-snap-zone="top-right"] {
    top: 16px;
    right: 16px;
}

.bt-dock-snap-zone[data-snap-zone="bottom-left"] {
    bottom: 16px;
    left: 16px;
}

.bt-dock-snap-zone[data-snap-zone="bottom-center"] {
    bottom: 16px;
    left: 50%;
    transform: translateX(-50%);
}

.bt-dock-snap-zone[data-snap-zone="bottom-right"] {
    bottom: 16px;
    right: 16px;
}

.bt-dock-snap-zone-active {
    border-style: solid;
    border-color: #a855f7;
    background: rgba(126, 34, 206, 0.8);
    color: #ffffff;
    box-shadow: 0 0 0 3px rgba(168, 85, 247, 0.3);
}

.bt-btn-dark {
    height: 26px;
    padding: 0 8px;
    font-size: 12px;
    line-height: 1;
    border-radius: 4px;
    background: #1f2937;
    border: 1px solid #4b5563;
    color: #f3f4f6;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
}

.bt-dock-items-bar .bt-btn-dark,
.bt-toolbar-dock:not(.bt-dock-vertical) .bt-btn-dark {
    border-radius: 9999px;
}

.bt-btn-dark-removed {
    border-style: dashed;
    border-color: #f59e0b;
    color: #fcd34d;
}

.bt-btn-overflow {
    border-color: rgba(168, 85, 247, 0.55);
    color: #e9d5ff;
}

.bt-btn-util-dark {
    height: 26px;
    padding: 0 8px;
    font-size: 12px;
    line-height: 1;
    border-radius: 4px;
    background: #7e22ce;
    border: 1px solid #9333ea;
    color: #ffffff;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
}

@media (hover: hover) {
    .bt-btn-dark:hover {
        background: #374151;
        border-color: #6b7280;
    }

    .bt-btn-util-dark:hover {
        background: #9333ea;
    }
}

.bt-btn-dark:active,
.bt-btn-util-dark:active {
    transform: scale(0.97);
}

@keyframes bt-dock-expand-up {
    from {
        opacity: 0;
        transform: translateY(6px) scale(0.96);
    }
    to {
        opacity: 1;
        transform: translateY(0) scale(1);
    }
}

@keyframes bt-dock-expand-down {
    from {
        opacity: 0;
        transform: translateY(-6px) scale(0.96);
    }
    to {
        opacity: 1;
        transform: translateY(0) scale(1);
    }
}

@keyframes bt-dock-expand-right {
    from {
        opacity: 0;
        transform: translateX(-6px);
    }
    to {
        opacity: 1;
        transform: translateX(0);
    }
}

@keyframes bt-dock-expand-left {
    from {
        opacity: 0;
        transform: translateX(6px);
    }
    to {
        opacity: 1;
        transform: translateX(0);
    }
}

.bt-dock-animate-expand.bt-dock-bottom-center .bt-dock-items-bar {
    animation: bt-dock-expand-up 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.bt-dock-animate-expand.bt-dock-top-center .bt-dock-items-bar {
    animation: bt-dock-expand-down 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.bt-dock-animate-expand.bt-dock-horizontal.bt-dock-side-left .bt-dock-anim-item {
    animation: bt-dock-expand-right 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.bt-dock-animate-expand.bt-dock-horizontal.bt-dock-side-right .bt-dock-anim-item {
    animation: bt-dock-expand-left 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.bt-dock-animate-expand.bt-dock-vertical.bt-dock-edge-top .bt-dock-anim-item {
    animation: bt-dock-expand-down 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.bt-dock-animate-expand.bt-dock-vertical.bt-dock-edge-bottom .bt-dock-anim-item {
    animation: bt-dock-expand-up 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

@media (prefers-reduced-motion: reduce) {
    .bt-dock-animate-expand.bt-dock-bottom-center .bt-dock-items-bar,
    .bt-dock-animate-expand.bt-dock-top-center .bt-dock-items-bar,
    .bt-dock-animate-expand.bt-dock-horizontal .bt-dock-anim-item,
    .bt-dock-animate-expand.bt-dock-vertical .bt-dock-anim-item {
        animation: none !important;
    }

    .bt-dock-handle,
    .bt-btn-dark,
    .bt-btn-util-dark,
    .bt-dock-snap-zone {
        transition: none !important;
    }

    .bt-btn-dark:active,
    .bt-btn-util-dark:active {
        transform: none !important;
    }
}

.bt-folder-wrap,
.bt-overflow-wrap {
    position: relative;
    display: inline-flex;
    flex-shrink: 0;
}

.bt-dropdown {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    min-width: 190px;
    max-width: calc(100vw - 16px);
    overflow: visible;
    background: #ffffff;
    border: 1px solid #d1d5db;
    border-radius: 6px;
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.16);
    padding: 0;
    z-index: 2147483640;
}

.bt-dropdown-scroll {
    max-height: 60vh;
    max-height: 60dvh;
    overflow-y: auto;
    padding: 4px;
}

.bt-dropdown::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: 100%;
    height: 8px;
    background: transparent;
    pointer-events: auto;
}

.bt-dropdown-up {
    top: auto;
    bottom: calc(100% + 6px);
}

.bt-dropdown-up::before {
    top: 100%;
    bottom: auto;
}

.bt-dropdown-left {
    left: 0;
    right: auto;
}

.bt-dropdown-right {
    left: auto;
    right: 0;
}

.bt-dropdown-center {
    left: 50%;
    right: auto;
    transform: translateX(-50%);
}

.bt-dropdown-vertical.bt-dropdown-side-right {
    left: calc(100% + 6px);
    right: auto;
}

.bt-dropdown-vertical.bt-dropdown-side-right::before {
    top: 0;
    bottom: 0;
    left: auto;
    right: 100%;
    width: 8px;
    height: auto;
}

.bt-dropdown-vertical.bt-dropdown-side-left {
    right: calc(100% + 6px);
    left: auto;
}

.bt-dropdown-vertical.bt-dropdown-side-left::before {
    top: 0;
    bottom: 0;
    left: 100%;
    right: auto;
    width: 8px;
    height: auto;
}

.bt-dropdown-vertical.bt-dropdown-side-top {
    top: 0;
    bottom: auto;
}

.bt-dropdown-vertical.bt-dropdown-side-bottom {
    top: auto;
    bottom: 0;
}

.bt-dropdown-item {
    width: 100%;
    text-align: left;
    padding: 6px 8px;
    border: none;
    background: transparent;
    border-radius: 4px;
    font-size: 12px;
    color: #1f2937;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    cursor: pointer;
}

.bt-dropdown-item:hover {
    background: #f3e8ff;
    color: #581c87;
}

.bt-dropdown-item-removed {
    color: #b45309;
}

.bt-overflow-folder-group {
    display: flex;
    flex-direction: column;
}

.bt-overflow-folder-toggle {
    font-weight: 500;
}

.bt-overflow-caret {
    font-size: 11px;
    color: #6b7280;
    flex-shrink: 0;
}

.bt-overflow-folder-items {
    padding-left: 10px;
    margin-left: 8px;
    border-left: 2px solid #e9d5ff;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.bt-amber-dot {
    display: inline-block;
    width: 6px;
    height: 6px;
    border-radius: 9999px;
    background: #f59e0b;
    margin-left: 3px;
}

/* Pills & Drag-and-Drop Feedback */
.pill-base {
    position: relative;
    height: 28px;
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    border-radius: 6px;
    font-size: 12px;
    line-height: 1;
    background: var(--bt-content);
    border: 1px solid var(--bt-border);
    color: var(--bt-fg);
}

.bt-pill-removed {
    border-color: var(--bt-amber);
}

.bt-pill-selected {
    border-color: var(--bt-primary);
    background: var(--bt-primary);
    color: var(--bt-primary-fg);
}

.bt-add-folder-pill {
    border-style: dashed;
    color: var(--bt-muted);
    background: transparent;
    cursor: pointer;
}

.bt-add-folder-pill:hover {
    color: var(--bt-fg);
    border-color: var(--bt-primary);
}

.bt-inline-edit-pill {
    border-color: var(--bt-primary);
    background: var(--bt-bg);
    padding: 0 8px;
}

.bt-inline-edit-input {
    font-size: 12px;
    background: transparent;
    border: none;
    outline: none;
    width: 112px;
    line-height: 1;
    color: var(--bt-fg);
}

.bt-inline-edit-ok {
    font-size: 12px;
    color: var(--bt-primary);
    font-weight: 700;
    background: transparent;
    border: none;
    cursor: pointer;
    line-height: 1;
    padding: 0 2px;
}

.drop-active-zone {
    outline: 2px dashed var(--bt-primary);
    outline-offset: 2px;
    background: color-mix(in srgb, var(--bt-primary) 10%, transparent) !important;
}

.drop-active-before::before,
.drop-active-after::after {
    content: '';
    position: absolute;
    top: -6px;
    bottom: -6px;
    width: 4px;
    border-radius: 9999px;
    background: var(--bt-primary);
    box-shadow: 0 0 0 2px var(--bt-bg), 0 0 10px var(--bt-primary);
    pointer-events: none;
    z-index: 25;
}

.drop-active-before::before {
    left: -6px;
}

.drop-active-after::after {
    right: -6px;
}

.drop-active-folder {
    outline: 2px solid var(--bt-primary);
    outline-offset: 1px;
    background: color-mix(in srgb, var(--bt-primary) 16%, transparent) !important;
}

.bt-hint-muted {
    color: var(--bt-muted);
    min-width: 0;
    overflow-wrap: break-word;
}

.bt-hint-active {
    color: var(--bt-primary);
    font-weight: 500;
    min-width: 0;
    overflow-wrap: break-word;
}

.bt-hint-blocked {
    color: var(--bt-danger);
    font-weight: 500;
    min-width: 0;
    overflow-wrap: break-word;
}

#drag-hint {
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

/* Overlays & Modals */
.bt-overlay-root {
    position: fixed;
    inset: 0;
    z-index: 2147483645;
    pointer-events: none;
}

.bt-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 2147483645;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    pointer-events: auto;
}

.bt-backdrop-top {
    align-items: flex-start;
    padding-top: 56px;
}

.bt-backdrop-sub {
    z-index: 2147483646;
    align-items: flex-start;
    padding-top: 16px;
    overflow-y: auto;
}

.bt-backdrop:has(~ .bt-backdrop:not(.hidden)) {
    background: transparent;
}

.bt-modal {
    background: var(--bt-card);
    color: var(--bt-fg);
    border: 1px solid var(--bt-border);
    border-radius: 12px;
    width: 100%;
    min-width: 0;
    max-width: min(520px, calc(100vw - 24px));
    max-height: calc(100vh - 24px);
    max-height: calc(100dvh - 24px);
    box-shadow: 0 22px 48px rgba(0, 0, 0, 0.32);
    overflow: hidden;
    display: flex;
    flex-direction: column;
}

#manager-backdrop {
    align-items: flex-start;
    padding-top: 16px;
}

.bt-modal-lg {
    max-width: min(896px, calc(100vw - 24px));
    height: calc(100vh - 32px);
    height: calc(100dvh - 32px);
    max-height: calc(100vh - 32px);
    max-height: calc(100dvh - 32px);
}

.bt-modal-sm {
    max-width: min(384px, calc(100vw - 24px));
}

.bt-modal-settings {
    max-width: min(480px, calc(100vw - 24px));
}

.bt-settings-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--bt-border);
}

.bt-settings-section:last-child {
    padding-bottom: 0;
    border-bottom: none;
}

.bt-pill-dimmed {
    opacity: 0.45;
    transition: opacity 120ms ease;
}

.bt-pill-dimmed:hover,
.bt-pill-dimmed:focus-within {
    opacity: 1;
}

.bt-segmented {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--bt-border);
    border-radius: 6px;
    background: var(--bt-bg);
    overflow: hidden;
    flex-wrap: nowrap;
}

.bt-segmented-btn {
    padding: 4px 8px;
    font-size: 11px;
    border: none;
    border-right: 1px solid var(--bt-border);
    background: transparent;
    color: var(--bt-muted);
    cursor: pointer;
    white-space: nowrap;
}

.bt-segmented-btn:last-child {
    border-right: none;
}

.bt-segmented-btn:hover {
    background: var(--bt-hover-bg);
    color: var(--bt-fg);
}

.bt-segmented-btn-active,
.bt-segmented-btn-active:hover {
    background: var(--bt-primary);
    color: var(--bt-primary-fg);
    font-weight: 500;
}

.bt-pill-draggable {
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
}

.bt-touch-ghost {
    position: fixed;
    pointer-events: none;
    z-index: 2147483647;
    transform: translate(-50%, -50%) scale(1.03);
    opacity: 0.92;
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.28);
    border-color: var(--bt-primary);
    background: var(--bt-card);
}

.bt-modal-header {
    padding: 12px 16px;
    border-bottom: 1px solid var(--bt-border);
    background: var(--bt-content);
}

.bt-row-between {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}

.bt-row-start-between {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
}

.bt-row-wrap {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
}

.bt-row-nowrap {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 8px;
}

.bt-title {
    font-size: 14px;
    font-weight: 600;
}

.bt-subtitle {
    font-size: 12px;
    color: var(--bt-muted);
    margin-top: 2px;
}

.bt-close-btn {
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    border-radius: 6px;
    border: 1px solid var(--bt-border);
    background: var(--bt-bg);
    color: var(--bt-fg);
    cursor: pointer;
    flex-shrink: 0;
}

.bt-close-btn:hover {
    background: var(--bt-hover-bg);
    border-color: var(--bt-primary);
    color: var(--bt-primary);
}

.bt-action-btn {
    padding: 5px 10px;
    font-size: 12px;
    border-radius: 6px;
    border: 1px solid var(--bt-border);
    background: var(--bt-bg);
    color: var(--bt-fg);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
}

.bt-action-btn:hover {
    background: var(--bt-hover-bg);
    border-color: var(--bt-primary);
}

.bt-action-btn-primary {
    background: var(--bt-primary);
    color: var(--bt-primary-fg);
    border-color: var(--bt-primary);
    font-weight: 500;
}

.bt-action-btn-primary:hover {
    background: var(--bt-primary-hover);
    border-color: var(--bt-primary-hover);
    color: var(--bt-primary-fg);
}

.bt-action-btn-danger {
    background: var(--bt-danger);
    color: var(--bt-danger-fg);
    border-color: var(--bt-danger);
    font-weight: 500;
}

.bt-action-btn-danger:hover {
    background: var(--bt-danger-hover);
}

.bt-action-btn-recording {
    border-color: var(--bt-primary);
    color: var(--bt-primary);
    font-weight: 600;
}

/* Manager Body */
.bt-manager-body {
    overflow-y: hidden;
    overflow-x: hidden;
    min-width: 0;
    min-height: 0;
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    scrollbar-width: thin;
    scrollbar-color: var(--bt-border) transparent;
}

.bt-sticky-section {
    position: sticky;
    top: 0;
    z-index: 10;
    flex-shrink: 0;
    padding: 14px 16px;
    border-bottom: 1px solid var(--bt-border);
    background: var(--bt-bg);
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
}

.bt-section-label {
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--bt-muted);
}

.bt-toolbar-strip {
    min-height: 48px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px;
    border-radius: 8px;
    border: 1px dashed var(--bt-border);
    background: var(--bt-card);
}

.bt-folder-drawer {
    border-radius: 8px;
    border: 1px solid var(--bt-border);
    background: var(--bt-content);
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.bt-folder-items-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 4px;
}

.bt-library-section {
    padding: 0 16px 16px;
    scroll-padding-top: 44px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    min-height: 0;
    flex: 1 1 auto;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: thin;
    scrollbar-color: var(--bt-border) transparent;
}

.bt-library-header {
    padding-top: 16px;
}

.bt-mgr-search {
    flex: 1 1 180px;
    min-width: 0;
    max-width: 100%;
    width: auto;
}

.bt-library-grid {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.bt-lib-group {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.bt-lib-group:has(.bt-library-card:focus-within) {
    z-index: 2;
}

.bt-lib-group:has(.bt-library-card:hover) {
    z-index: 3;
}

.bt-lib-group:has(.bt-popover) {
    z-index: 35;
}

.bt-group-hdr {
    position: sticky;
    top: 0;
    z-index: 10;
    background: var(--bt-bg);
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    padding: 8px 2px 6px;
    border-bottom: 1px solid var(--bt-border);
}

.bt-group-hdr-left {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.bt-group-title {
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.02em;
    color: var(--bt-fg);
}

.bt-group-meta {
    font-size: 12px;
    color: var(--bt-muted);
}

.bt-group-count {
    font-size: 11.5px;
    font-weight: 600;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--bt-content);
    border: 1px solid var(--bt-border);
    color: var(--bt-muted);
}

.bt-group-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(360px, 100%), 1fr));
    align-items: start;
    gap: 8px;
}

.bt-library-card-removed {
    border-color: var(--bt-amber);
    background: var(--bt-amber-bg);
}

.bt-card-meta {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
}

.bt-chips-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}

.bt-chip-divider {
    width: 1px;
    height: 16px;
    background: var(--bt-border);
    margin: 0 2px;
}

.bt-site-toggle {
    border: 1px solid var(--bt-border);
    background: transparent;
    color: var(--bt-muted);
    border-radius: 999px;
    padding: 2px 10px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    line-height: 1.5;
}

.bt-site-toggle:hover {
    background: var(--bt-content);
    color: var(--bt-fg);
}

.bt-site-toggle-active,
.bt-site-toggle-active:hover {
    background: rgba(16, 185, 129, 0.14);
    border-color: #10b981;
    color: #059669;
    font-weight: 600;
}

@media (prefers-color-scheme: dark) {
    .bt-site-toggle-active,
    .bt-site-toggle-active:hover {
        color: #34d399;
    }
}

.bt-help-btn {
    border: 1px solid var(--bt-border);
    background: var(--bt-content);
    color: var(--bt-muted);
    border-radius: 6px;
    width: 28px;
    height: 28px;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
}

.bt-help-btn:hover,
.bt-help-btn-active {
    border-color: var(--bt-primary);
    color: var(--bt-primary);
}

.bt-search-help-popover {
    width: 420px;
    max-width: calc(100vw - 24px);
    max-height: min(440px, calc(100vh - 32px));
    max-height: min(440px, calc(100dvh - 32px));
}

.bt-search-help-row {
    display: grid;
    grid-template-columns: 112px minmax(0, 1fr);
    align-items: baseline;
    gap: 10px;
    padding: 4px 0;
    border-bottom: 1px solid var(--bt-border);
    font-size: 12px;
}

.bt-search-help-row:last-child {
    border-bottom: none;
}

.bt-search-help-ex {
    justify-self: start;
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 11.5px;
    background: var(--bt-content);
    border: 1px solid var(--bt-border);
    color: var(--bt-primary);
    border-radius: 5px;
    padding: 2px 6px;
    cursor: pointer;
    white-space: nowrap;
}

.bt-search-help-ex:hover {
    border-color: var(--bt-primary);
}

.bt-library-card {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
    padding: 8px 12px;
    border-radius: 8px;
    border: 1px solid var(--bt-border);
    background: var(--bt-content);
    cursor: default;
    transition: border-color 120ms ease;
}

.bt-library-card:hover {
    border-color: var(--bt-primary);
    z-index: 9;
}

.bt-library-card:focus-within {
    border-color: var(--bt-primary);
    z-index: 8;
}

.bt-card-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1 1 auto;
}

.bt-card-title-row {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 6px;
    min-width: 0;
}

.bt-card-title {
    font-weight: 500;
    min-width: 0;
    flex: 0 1 auto;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.bt-card-tooltip {
    position: absolute;
    left: 40px;
    bottom: calc(100% + 5px);
    max-width: calc(100% - 48px);
    padding: 5px 9px;
    border-radius: 6px;
    background: var(--bt-fg);
    color: var(--bt-bg);
    font-size: 12px;
    font-weight: 500;
    line-height: 1.35;
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.24);
    pointer-events: none;
    opacity: 0;
    transform: translateY(2px);
    transition: opacity 90ms ease, transform 90ms ease;
    z-index: 5;
    white-space: normal;
    overflow-wrap: anywhere;
}

.bt-library-card[data-tooltip-pos="bottom"] .bt-card-tooltip {
    bottom: auto;
    top: calc(100% + 5px);
    transform: translateY(-2px);
}

.bt-library-card[data-truncated="true"]:not([data-tooltip-suppressed="true"]):hover .bt-card-tooltip,
.bt-library-card[data-truncated="true"]:not([data-tooltip-suppressed="true"]):focus-within .bt-card-tooltip {
    opacity: 1;
    transform: translateY(0);
}

.bt-library-grid[data-dragging="true"] .bt-card-tooltip {
    opacity: 0 !important;
}

.bt-grip {
    font-size: 12px;
    color: var(--bt-muted);
    -webkit-user-select: none;
    user-select: none;
    touch-action: none;
    cursor: grab;
    padding: 3px;
    border-radius: 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: color 120ms ease, background 120ms ease;
}

.bt-grip:hover {
    color: var(--bt-fg);
    background: var(--bt-hover-bg);
}

.bt-grip:active {
    cursor: grabbing;
}

.bt-status-slot {
    width: 22px;
    height: 22px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    line-height: 1;
    flex-shrink: 0;
    background: transparent;
    border: none;
    border-radius: 4px;
    padding: 0;
    transition: color 120ms ease, background 120ms ease;
}

.bt-remove-chip-btn {
    color: var(--bt-muted);
    cursor: pointer;
    width: 18px;
    height: 18px;
}

.bt-remove-chip-btn:hover {
    color: var(--bt-danger);
    background: rgba(239, 68, 68, 0.1);
}

.bt-inline-rename-btn {
    color: var(--bt-muted);
    cursor: pointer;
    width: 18px;
    height: 18px;
}

.bt-inline-rename-btn:hover {
    color: var(--bt-primary);
    background: rgba(124, 58, 237, 0.1);
}

.bt-star-btn {
    cursor: pointer;
    color: var(--bt-muted);
}

.bt-star-btn .bt-icon-star {
    transform-origin: center;
    transition: transform 140ms ease;
}

.bt-star-btn .bt-star-path {
    fill: rgba(251, 191, 36, 0);
    transition: fill 140ms ease, stroke 140ms ease;
}

.bt-star-btn:hover {
    color: #fbbf24;
}

.bt-star-btn:hover .bt-icon-star {
    transform: scale(1.1);
}

.bt-star-btn:hover .bt-star-path {
    fill: rgba(251, 191, 36, 0.22);
}

.bt-star-active {
    color: #f59e0b;
}

.bt-star-active .bt-star-path {
    fill: rgba(245, 158, 11, 1);
}

.bt-star-active:hover {
    color: #d97706;
}

.bt-star-active:hover .bt-star-path {
    fill: rgba(217, 119, 6, 1);
}

@media (prefers-color-scheme: dark) {
    .bt-star-active {
        color: #fbbf24;
    }

    .bt-star-active .bt-star-path {
        fill: rgba(251, 191, 36, 1);
    }

    .bt-star-active:hover {
        color: #fcd34d;
    }

    .bt-star-active:hover .bt-star-path {
        fill: rgba(252, 211, 77, 1);
    }

    .bt-remove-chip-btn:hover {
        background: rgba(248, 113, 113, 0.16);
    }
}

.bt-badge {
    font-size: 12px;
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--bt-bg);
    border: 1px solid var(--bt-border);
    color: var(--bt-muted);
    max-width: 140px;
    overflow: hidden;
    text-overflow: ellipsis;
    flex-shrink: 0;
    white-space: nowrap;
}

.bt-badge-removed {
    background: var(--bt-amber-bg);
    border-color: var(--bt-amber);
    color: var(--bt-amber);
    font-weight: 500;
}

.bt-badge-folder {
    cursor: pointer;
    color: var(--bt-fg);
}

.bt-badge-folder:hover {
    border-color: var(--bt-primary);
}

.bt-mini-btn {
    font-size: 12px;
    padding: 4px 6px;
    border-radius: 4px;
    border: 1px solid var(--bt-border);
    background: var(--bt-bg);
    color: var(--bt-fg);
    cursor: pointer;
    line-height: 1;
    white-space: nowrap;
    flex-shrink: 0;
}

.bt-mini-btn:hover {
    background: var(--bt-hover-bg);
    border-color: var(--bt-primary);
    color: var(--bt-primary);
}

.bt-mini-btn-active {
    background: rgba(124, 58, 237, 0.1);
    border-color: var(--bt-primary);
    color: var(--bt-primary);
}

.bt-mini-btn-danger:hover {
    background: rgba(239, 68, 68, 0.1);
    border-color: var(--bt-danger);
    color: var(--bt-danger);
}

.bt-action-svg,
.bt-icon-svg {
    display: block;
    flex-shrink: 0;
}

.bt-inline-icon-wrap {
    display: inline-flex;
    align-items: center;
    gap: 5px;
}

.bt-icon-folder {
    color: var(--bt-amber);
}

.bt-icon-warning {
    color: var(--bt-amber);
}

.bt-gear-btn .bt-icon-settings {
    transition: color 140ms ease;
}

.bt-gear-btn .bt-gear-teeth {
    transform-box: view-box;
    transform-origin: 8px 8px;
    transition: transform 260ms ease;
}

.bt-gear-btn:hover .bt-icon-settings {
    color: var(--bt-primary);
}

.bt-gear-btn:hover .bt-gear-teeth {
    transform: rotate(45deg);
}

.bt-ext-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    text-decoration: none;
}

.bt-ext-link:hover {
    text-decoration: underline;
}

.bt-ext-link .bt-icon-external-link {
    transition: transform 130ms ease;
}

.bt-ext-link:hover .bt-icon-external-link {
    transform: translate(1.5px, -1.5px);
}

.bt-palette-back-row .bt-icon-arrow-left {
    color: var(--bt-muted);
    transition: transform 130ms ease, color 130ms ease;
}

.bt-palette-back-row:hover .bt-icon-arrow-left {
    transform: translateX(-2px);
    color: var(--bt-primary);
}

.bt-folder-chev {
    transform-origin: center;
    transition: transform 150ms ease, color 150ms ease;
    color: var(--bt-muted);
}

.bt-pill-selected .bt-folder-chev,
[aria-expanded="true"] .bt-folder-chev {
    transform: rotate(180deg);
    color: var(--bt-amber);
}

.bt-pill-selected .bt-icon-folder,
.bt-pill-selected .bt-folder-chev {
    color: var(--bt-primary-fg);
}

.bt-toolbar-hidden-note {
    font-size: 11.5px;
    color: var(--bt-muted);
    font-style: italic;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--bt-bg);
    border: 1px solid var(--bt-border);
}

.bt-help-btn-active {
    background: rgba(124, 58, 237, 0.1);
}

@media (prefers-color-scheme: dark) {
    .bt-mini-btn-active,
    .bt-help-btn-active {
        background: rgba(139, 92, 246, 0.18);
    }

    .bt-mini-btn-danger:hover {
        background: rgba(248, 113, 113, 0.16);
    }
}

@media (prefers-reduced-motion: reduce) {
    .bt-star-btn .bt-icon-star,
    .bt-gear-btn .bt-gear-teeth,
    .bt-ext-link .bt-icon-external-link,
    .bt-palette-back-row .bt-icon-arrow-left,
    .bt-folder-chev {
        transition: none !important;
        transform: none !important;
    }
}

.bt-mini-btn-square {
    width: 24px;
    height: 24px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}

.bt-mini-btn-primary {
    background: var(--bt-primary);
    color: var(--bt-primary-fg);
    border-color: var(--bt-primary);
    padding: 4px 8px;
}

.bt-mini-btn-primary:hover {
    background: var(--bt-primary-hover);
    border-color: var(--bt-primary-hover);
    color: var(--bt-primary-fg);
}

.bt-popover {
    position: fixed;
    left: 16px;
    top: 16px;
    width: 288px;
    max-width: calc(100vw - 16px);
    max-height: min(320px, calc(100vh - 32px));
    max-height: min(320px, calc(100dvh - 32px));
    overflow-y: auto;
    padding: 10px;
    border-radius: 8px;
    border: 1px solid var(--bt-border);
    background: var(--bt-card);
    box-shadow: 0 14px 32px rgba(0, 0, 0, 0.24);
    z-index: 2147483646;
    font-size: 12px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    cursor: default;
    -webkit-user-select: text;
    user-select: text;
}

.bt-pack-popover {
    width: 320px;
    max-width: calc(100vw - 16px);
}

/* Command Palette */
.bt-palette-search-row {
    padding: 12px;
    border-bottom: 1px solid var(--bt-border);
    display: flex;
    align-items: center;
    gap: 8px;
}

.bt-palette-input {
    width: 100%;
    min-width: 0;
    background: transparent;
    border: none;
    outline: none;
    font-size: 13px;
    color: var(--bt-fg);
}

.bt-palette-chips {
    padding: 6px 12px;
    border-bottom: 1px solid var(--bt-border);
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
}

.bt-palette-chip {
    border: 1px solid var(--bt-border);
    background: transparent;
    color: var(--bt-muted);
    border-radius: 999px;
    padding: 2px 10px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    line-height: 1.5;
}

.bt-palette-chip:hover {
    background: var(--bt-content);
    color: var(--bt-fg);
}

.bt-palette-chip-active,
.bt-palette-chip-active:hover {
    background: var(--bt-primary);
    border-color: var(--bt-primary);
    color: var(--bt-primary-fg);
}

.bt-palette-list {
    max-height: min(420px, 60vh);
    overflow-y: auto;
    min-width: 0;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    scrollbar-width: thin;
    scrollbar-color: var(--bt-border) transparent;
}

.bt-palette-group {
    padding: 6px 8px 2px;
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    color: var(--bt-muted);
    flex-shrink: 0;
}

.bt-palette-item {
    width: 100%;
    min-width: 0;
    overflow: hidden;
    text-align: left;
    padding: 8px 10px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: var(--bt-fg);
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex-shrink: 0;
}

.bt-palette-item .bt-row-nowrap {
    justify-content: space-between;
    width: 100%;
    min-width: 0;
}

.bt-palette-item-title {
    font-weight: 500;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bt-palette-item .bt-badge {
    max-width: 195px;
}

.bt-palette-item .bt-subtitle {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
}

.bt-palette-item:hover {
    background: var(--bt-content);
}

.bt-palette-item-active,
.bt-palette-item-active:hover {
    background: var(--bt-primary);
    color: var(--bt-primary-fg);
}

.bt-palette-item-active .bt-badge {
    background: rgba(255, 255, 255, 0.18);
    border-color: rgba(255, 255, 255, 0.3);
    color: var(--bt-primary-fg);
}

.bt-palette-footer {
    padding: 8px 12px;
    border-top: 1px solid var(--bt-border);
    background: var(--bt-content);
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 12px;
    color: var(--bt-muted);
}

/* Forms & Inputs */
.bt-input,
.bt-textarea {
    width: 100%;
    min-width: 0;
    font-size: 12px;
    padding: 6px 10px;
    border-radius: 6px;
    border: 1px solid var(--bt-border);
    background: var(--bt-bg);
    color: var(--bt-fg);
}

.bt-textarea {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.bt-form-body {
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    overflow-y: auto;
    min-height: 0;
    flex: 1 1 auto;
    min-width: 0;
}

.bt-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.bt-label {
    font-size: 12px;
    font-weight: 500;
}

@media (max-width: 600px), (max-height: 760px) {
    .bt-sticky-section {
        position: static;
    }

    .bt-manager-body {
        overflow-y: auto;
        overscroll-behavior: contain;
        scroll-padding-top: 44px;
    }

    .bt-library-section {
        flex: 0 0 auto;
        overflow-y: visible;
    }
}

/* Only the outer scroller contains overscroll. Nested scroll containers (e.g. .bt-library-section,
   which is overflow-y:auto but often not overflowing) must keep the default so touch scrolls chain
   up to .bt-manager-body — Firefox Android otherwise swallows the gesture entirely. */
.bt-manager-body {
    overscroll-behavior: contain;
}

@media (max-width: 600px) {
    .bt-backdrop {
        padding: 12px;
    }

    .bt-backdrop-top {
        padding-top: 24px;
    }

    #manager-backdrop,
    .bt-backdrop-sub {
        padding-top: 12px;
    }

    .bt-modal,
    .bt-modal-lg,
    .bt-modal-sm {
        max-width: calc(100vw - 24px);
    }

    .bt-modal-lg {
        height: calc(100vh - 24px);
        height: calc(100dvh - 24px);
        max-height: calc(100vh - 24px);
        max-height: calc(100dvh - 24px);
    }

    .bt-modal-header {
        padding: 10px 12px;
    }

    .bt-sticky-section,
    .bt-form-body {
        padding: 12px;
    }

    .bt-library-section {
        padding: 0 12px 12px;
    }

    .bt-library-header {
        padding-top: 12px;
    }

    #drag-hint {
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
        line-height: 1.4;
        min-height: 2.8em;
    }

    .bt-popover {
        max-width: calc(100vw - 16px);
    }

    .bt-pack-popover {
        width: min(320px, calc(100vw - 16px));
    }
}

@media (pointer: coarse), (max-width: 600px) {
    .bt-grip {
        min-width: 32px;
        min-height: 32px;
        padding: 8px;
        margin: -4px 0 -4px -6px;
    }
}

/* Toast */
.bt-toast {
    position: fixed;
    bottom: 16px;
    left: 16px;
    z-index: 2147483647;
    background: #111827;
    color: #ffffff;
    font-size: 12px;
    padding: 8px 12px;
    border-radius: 6px;
    border: 1px solid #374151;
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.25);
    pointer-events: auto;
}
`;
    }

    function applyNoAutocomplete(el, { disableTextCorrection = false } = {}) {
        if (!el || typeof el.setAttribute !== 'function') {
            return el;
        }
        el.setAttribute('autocomplete', 'off');
        if (disableTextCorrection) {
            el.setAttribute('autocorrect', 'off');
            el.setAttribute('autocapitalize', 'none');
            el.setAttribute('spellcheck', 'false');
        }
        return el;
    }

    function createInlineEditPill({
        doc,
        initialValue = '',
        placeholder = '',
        onCommit,
        onCancel,
    }) {
        const resolvedDoc = doc || (typeof document !== 'undefined' ? document : null);
        const wrap = resolvedDoc.createElement('div');
        wrap.className = 'pill-base bt-inline-edit-pill';

        const inp = resolvedDoc.createElement('input');
        inp.type = 'text';
        inp.value = initialValue || '';
        inp.placeholder = placeholder || '';
        inp.className = 'bt-inline-edit-input';
        applyNoAutocomplete(inp);

        let done = false;
        const commit = () => {
            if (!done) {
                done = true;
                if (typeof onCommit === 'function') {
                    onCommit(String(inp.value || '').trim());
                }
            }
        };
        const cancel = () => {
            if (!done) {
                done = true;
                if (typeof onCancel === 'function') {
                    onCancel();
                }
            }
        };

        inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                commit();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                cancel();
            }
        });
        inp.addEventListener('blur', commit);

        const ok = resolvedDoc.createElement('button');
        ok.type = 'button';
        ok.className = 'bt-inline-edit-ok';
        ok.title = 'Save (Enter)';
        ok.setAttribute('aria-label', 'Save');
        ok.appendChild(createIconSvg(resolvedDoc, 'check', { size: 13 }));
        ok.addEventListener('mousedown', (e) => {
            e.preventDefault();
            commit();
        });

        wrap.append(inp, ok);
        setTimeout(() => {
            if (typeof inp.focus === 'function') {
                inp.focus();
            }
            if (initialValue && typeof inp.select === 'function') {
                inp.select();
            }
        }, 10);
        return wrap;
    }

    function setDropFeedback(root, dragState, key, styleClass, hintText, blocked = false) {
        if (root) {
            const hintEl =
                typeof root.getElementById === 'function'
                    ? root.getElementById('drag-hint')
                    : root.querySelector('#drag-hint');
            if (hintEl) {
                hintEl.textContent = hintText || DEFAULT_DRAG_HINT;
                hintEl.classList.remove('bt-hint-blocked', 'bt-hint-active', 'bt-hint-muted');
                if (blocked) {
                    hintEl.classList.add('bt-hint-blocked');
                } else if (hintText) {
                    hintEl.classList.add('bt-hint-active');
                } else {
                    hintEl.classList.add('bt-hint-muted');
                }
            }
        }

        if (dragState && key) {
            dragState.activeHintKey = key;
        }
        if (
            dragState &&
            dragState.activeDropKey === key &&
            dragState.activeDropStyle === styleClass
        ) {
            return;
        }
        if (dragState) {
            dragState.activeDropKey = key;
            dragState.activeDropStyle = styleClass;
        }
        if (root && typeof root.querySelectorAll === 'function') {
            root.querySelectorAll('[data-drop-key]').forEach((el) => {
                el.classList.remove(
                    'drop-active-zone',
                    'drop-active-before',
                    'drop-active-after',
                    'drop-active-folder'
                );
                if (key && el.dataset && el.dataset.dropKey === key && styleClass) {
                    el.classList.add(styleClass);
                }
            });
        }
    }

    function syncLibraryGridDragging(root, dragState) {
        const grid =
            root &&
            (typeof root.getElementById === 'function'
                ? root.getElementById('library-grid')
                : typeof root.querySelector === 'function'
                  ? root.querySelector('#library-grid')
                  : null);
        if (!grid || !grid.dataset) {
            return;
        }
        if (dragState && dragState.dragPayload) {
            grid.dataset.dragging = 'true';
        } else {
            delete grid.dataset.dragging;
        }
    }

    function clearDropFeedback(root, dragState) {
        if (dragState) {
            dragState.activeHintKey = null;
        }
        syncLibraryGridDragging(root, dragState);
        setDropFeedback(root, dragState, null, null, null, false);
    }

    const dropTargetRegistry = new WeakMap();

    function applyDropPlanFeedback(root, dragState, key, plan) {
        if (!plan) {
            clearDropFeedback(root, dragState);
            return { accepted: false, blocked: false, plan: null };
        }
        if (plan.blocked) {
            setDropFeedback(root, dragState, null, null, plan.hint, true);
            if (dragState) {
                dragState.activeHintKey = key;
            }
            return { accepted: false, blocked: true, plan };
        }
        setDropFeedback(root, dragState, key, plan.style, plan.hint, false);
        return { accepted: true, blocked: false, plan };
    }

    function clearDropTarget(el) {
        if (!el) {
            return;
        }
        dropTargetRegistry.delete(el);
        if (el.dataset) {
            delete el.dataset.dropKey;
        }
        el.ondragover = null;
        el.ondragleave = null;
        el.ondrop = null;
        if (el.classList) {
            el.classList.remove(
                'drop-active-zone',
                'drop-active-before',
                'drop-active-after',
                'drop-active-folder'
            );
        }
    }

    function bindDropTarget(el, key, resolve, context = {}) {
        if (!el) {
            return;
        }
        const root = context.root || null;
        const dragState = context.dragState || {
            dragPayload: null,
            activeDropKey: null,
            activeDropStyle: null,
            activeHintKey: null,
        };

        el.dataset.dropKey = key;
        dropTargetRegistry.set(el, { el, key, resolve, root, dragState });

        el.ondragover = (e) => {
            if (!dragState.dragPayload) {
                return;
            }
            const plan = resolve(dragState.dragPayload, e);
            if (typeof e.stopPropagation === 'function') {
                e.stopPropagation();
            }
            const outcome = applyDropPlanFeedback(root, dragState, key, plan);
            if (!outcome.accepted) {
                if (e.dataTransfer) {
                    e.dataTransfer.dropEffect = 'none';
                }
                return;
            }
            if (typeof e.preventDefault === 'function') {
                e.preventDefault();
            }
            if (e.dataTransfer) {
                e.dataTransfer.dropEffect = 'move';
            }
        };

        el.ondragleave = (e) => {
            if (typeof e.stopPropagation === 'function') {
                e.stopPropagation();
            }
            if (
                e.relatedTarget &&
                (typeof el.contains !== 'function' || !el.contains(e.relatedTarget)) &&
                (dragState.activeDropKey === key || dragState.activeHintKey === key)
            ) {
                clearDropFeedback(root, dragState);
            }
        };

        el.ondrop = (e) => {
            if (!dragState.dragPayload) {
                return;
            }
            const plan = resolve(dragState.dragPayload, e);
            if (typeof e.stopPropagation === 'function') {
                e.stopPropagation();
            }
            if (!plan || plan.blocked) {
                clearDropFeedback(root, dragState);
                return;
            }
            if (typeof e.preventDefault === 'function') {
                e.preventDefault();
            }
            dragState.dragPayload = null;
            clearDropFeedback(root, dragState);
            if (typeof plan.accept === 'function') {
                plan.accept();
            }
        };
    }

    function resolveDropTargetAtPoint(root, doc, clientX, clientY) {
        if (typeof clientX !== 'number' || typeof clientY !== 'number') {
            return null;
        }
        let hitEl = null;
        if (root && typeof root.elementFromPoint === 'function') {
            hitEl = root.elementFromPoint(clientX, clientY);
        } else if (doc && typeof doc.elementFromPoint === 'function') {
            hitEl = doc.elementFromPoint(clientX, clientY);
        }
        let curr = hitEl;
        while (curr && curr !== root) {
            if (dropTargetRegistry.has(curr)) {
                return dropTargetRegistry.get(curr);
            }
            curr = curr.parentNode || null;
        }
        return null;
    }

    function isInsideInteractiveButton(target, boundary) {
        let curr = target;
        while (curr && curr !== boundary) {
            if (curr.tagName === 'BUTTON') {
                return true;
            }
            curr = curr.parentNode || null;
        }
        return false;
    }

    function attachTouchPointerDrag({
        triggerEl,
        sourceEl,
        payload,
        label,
        root,
        doc,
        dragState,
        onSuppressClick = null,
    }) {
        if (!triggerEl || !sourceEl) {
            return;
        }
        triggerEl.onpointerdown = (e) => {
            if (e.pointerType === 'mouse') {
                return;
            }
            if (typeof e.button === 'number' && e.button !== 0) {
                return;
            }
            if (triggerEl === sourceEl && isInsideInteractiveButton(e.target, sourceEl)) {
                return;
            }
            if (dragState.cancelTouchDrag) {
                dragState.cancelTouchDrag();
            }

            const pointerId = e.pointerId ?? null;
            const startX = typeof e.clientX === 'number' ? e.clientX : 0;
            const startY = typeof e.clientY === 'number' ? e.clientY : 0;
            const handledEvents = new WeakSet();
            let started = false;
            let ghostEl = null;
            let autoScrollRaf = null;
            let autoScrollDelta = 0;
            const prevOpacity = sourceEl.style ? sourceEl.style.opacity : '';

            const scrollContainer =
                root && typeof root.querySelector === 'function'
                    ? root.querySelector('.bt-manager-body')
                    : null;

            const stopAutoScroll = () => {
                autoScrollDelta = 0;
                if (autoScrollRaf !== null && typeof cancelAnimationFrame === 'function') {
                    cancelAnimationFrame(autoScrollRaf);
                }
                autoScrollRaf = null;
            };

            const stepAutoScroll = () => {
                autoScrollRaf = null;
                if (!started || !autoScrollDelta || !scrollContainer) {
                    return;
                }
                const maxScroll = Math.max(
                    0,
                    (Number(scrollContainer.scrollHeight) || 0) -
                        (Number(scrollContainer.clientHeight) || 0)
                );
                if (maxScroll <= 0) {
                    return;
                }
                const nextTop = Math.max(
                    0,
                    Math.min(maxScroll, (Number(scrollContainer.scrollTop) || 0) + autoScrollDelta)
                );
                if (nextTop !== scrollContainer.scrollTop) {
                    scrollContainer.scrollTop = nextTop;
                }
                if (typeof requestAnimationFrame === 'function') {
                    autoScrollRaf = requestAnimationFrame(stepAutoScroll);
                }
            };

            const updateAutoScroll = (clientY) => {
                if (
                    !started ||
                    !scrollContainer ||
                    typeof scrollContainer.getBoundingClientRect !== 'function'
                ) {
                    stopAutoScroll();
                    return;
                }
                const rect = scrollContainer.getBoundingClientRect();
                const edgePx = 48;
                const maxScroll = Math.max(
                    0,
                    (Number(scrollContainer.scrollHeight) || 0) -
                        (Number(scrollContainer.clientHeight) || 0)
                );
                if (maxScroll <= 0) {
                    stopAutoScroll();
                    return;
                }
                if (clientY < rect.top + edgePx && (Number(scrollContainer.scrollTop) || 0) > 0) {
                    const ratio = Math.min(1, Math.max(0.2, (rect.top + edgePx - clientY) / edgePx));
                    autoScrollDelta = -Math.round(14 * ratio);
                } else if (
                    clientY > rect.bottom - edgePx &&
                    (Number(scrollContainer.scrollTop) || 0) < maxScroll
                ) {
                    const ratio = Math.min(
                        1,
                        Math.max(0.2, (clientY - (rect.bottom - edgePx)) / edgePx)
                    );
                    autoScrollDelta = Math.round(14 * ratio);
                } else {
                    stopAutoScroll();
                    return;
                }
                if (autoScrollRaf === null && typeof requestAnimationFrame === 'function') {
                    autoScrollRaf = requestAnimationFrame(stepAutoScroll);
                }
            };

            const onTouchMove = (ev) => {
                if (ev && ev.cancelable !== false && typeof ev.preventDefault === 'function') {
                    ev.preventDefault();
                }
            };

            if (typeof triggerEl.setPointerCapture === 'function' && pointerId !== null) {
                try {
                    triggerEl.setPointerCapture(pointerId);
                } catch {}
            }

            const cleanup = () => {
                stopAutoScroll();
                if (doc && typeof doc.removeEventListener === 'function') {
                    doc.removeEventListener('pointermove', onPointerMove);
                    doc.removeEventListener('pointerup', onPointerUp);
                    doc.removeEventListener('pointercancel', onPointerCancel);
                    doc.removeEventListener('touchmove', onTouchMove, { passive: false });
                }
                triggerEl.removeEventListener('pointermove', onPointerMove);
                triggerEl.removeEventListener('pointerup', onPointerUp);
                triggerEl.removeEventListener('pointercancel', onPointerCancel);
                triggerEl.removeEventListener('touchmove', onTouchMove, { passive: false });
                if (
                    typeof triggerEl.releasePointerCapture === 'function' &&
                    pointerId !== null &&
                    typeof triggerEl.hasPointerCapture === 'function' &&
                    triggerEl.hasPointerCapture(pointerId)
                ) {
                    try {
                        triggerEl.releasePointerCapture(pointerId);
                    } catch {}
                }
                if (ghostEl && ghostEl.parentNode) {
                    ghostEl.parentNode.removeChild(ghostEl);
                }
                ghostEl = null;
                if (sourceEl.style && started) {
                    sourceEl.style.opacity = prevOpacity || '1';
                }
                if (dragState.cancelTouchDrag === cancelSession) {
                    dragState.cancelTouchDrag = null;
                }
            };

            const cancelSession = () => {
                cleanup();
                if (started) {
                    dragState.dragPayload = null;
                    clearDropFeedback(root, dragState);
                }
                started = false;
            };

            dragState.cancelTouchDrag = cancelSession;

            const isMatchingPointer = (ev) =>
                !ev ||
                handledEvents.has(ev) ||
                (pointerId !== null && ev.pointerId !== undefined && ev.pointerId !== pointerId);

            const onPointerMove = (ev) => {
                if (isMatchingPointer(ev)) {
                    return;
                }
                handledEvents.add(ev);
                const clientX = typeof ev.clientX === 'number' ? ev.clientX : startX;
                const clientY = typeof ev.clientY === 'number' ? ev.clientY : startY;
                const dx = clientX - startX;
                const dy = clientY - startY;

                if (!started) {
                    if (Math.hypot(dx, dy) <= DRAG_THRESHOLD_PX) {
                        return;
                    }
                    started = true;
                    dragState.dragPayload = payload;
                    syncLibraryGridDragging(root, dragState);
                    if (sourceEl.style) {
                        sourceEl.style.opacity = '0.5';
                    }
                    if (doc && root) {
                        ghostEl = doc.createElement('div');
                        ghostEl.className = 'pill-base bt-touch-ghost';
                        ghostEl.textContent = label || payload.scriptId || 'Item';
                        root.appendChild(ghostEl);
                    }
                }

                if (typeof ev.preventDefault === 'function') {
                    ev.preventDefault();
                }
                if (ghostEl && ghostEl.style) {
                    ghostEl.style.left = `${Math.round(clientX)}px`;
                    ghostEl.style.top = `${Math.round(clientY)}px`;
                }
                updateAutoScroll(clientY);

                const hit = resolveDropTargetAtPoint(root, doc, clientX, clientY);
                if (!hit) {
                    clearDropFeedback(root, dragState);
                    return;
                }
                const plan = hit.resolve(dragState.dragPayload, { clientX, clientY });
                applyDropPlanFeedback(root, dragState, hit.key, plan);
            };

            const onPointerUp = (ev) => {
                if (isMatchingPointer(ev)) {
                    return;
                }
                handledEvents.add(ev);
                const clientX = typeof ev.clientX === 'number' ? ev.clientX : startX;
                const clientY = typeof ev.clientY === 'number' ? ev.clientY : startY;
                const wasStarted = started;
                cleanup();
                if (!wasStarted) {
                    return;
                }
                if (typeof onSuppressClick === 'function') {
                    onSuppressClick();
                }
                const activePayload = dragState.dragPayload;
                const hit = activePayload
                    ? resolveDropTargetAtPoint(root, doc, clientX, clientY)
                    : null;
                const plan = hit ? hit.resolve(activePayload, { clientX, clientY }) : null;
                dragState.dragPayload = null;
                clearDropFeedback(root, dragState);
                if (plan && !plan.blocked && typeof plan.accept === 'function') {
                    plan.accept();
                }
            };

            const onPointerCancel = (ev) => {
                if (isMatchingPointer(ev)) {
                    return;
                }
                handledEvents.add(ev);
                cancelSession();
            };

            if (doc && typeof doc.addEventListener === 'function') {
                doc.addEventListener('pointermove', onPointerMove);
                doc.addEventListener('pointerup', onPointerUp);
                doc.addEventListener('pointercancel', onPointerCancel);
                doc.addEventListener('touchmove', onTouchMove, { passive: false });
            }
            triggerEl.addEventListener('pointermove', onPointerMove);
            triggerEl.addEventListener('pointerup', onPointerUp);
            triggerEl.addEventListener('pointercancel', onPointerCancel);
            triggerEl.addEventListener('touchmove', onTouchMove, { passive: false });
        };
    }

    function attachDraggable(el, payload, root, dragState, handleEl = null) {
        if (handleEl) {
            el.draggable = false;
            const enableDrag = () => {
                el.draggable = true;
            };
            const disableDrag = () => {
                el.draggable = false;
            };
            handleEl.addEventListener('mousedown', enableDrag);
            handleEl.addEventListener('mouseup', disableDrag);
            el.addEventListener('mouseup', disableDrag);
        } else {
            el.draggable = true;
        }
        el.ondragstart = (e) => {
            if (handleEl && e && e.isTrusted && !el.draggable) {
                if (typeof e.preventDefault === 'function') {
                    e.preventDefault();
                }
                return;
            }
            dragState.dragPayload = payload;
            syncLibraryGridDragging(root, dragState);
            if (e && e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                if (typeof e.dataTransfer.setData === 'function') {
                    e.dataTransfer.setData(
                        'text/plain',
                        payload.scriptId || String(payload.index ?? '')
                    );
                }
            }
            if (el.style) {
                el.style.opacity = '0.5';
            }
        };
        el.ondragend = () => {
            if (handleEl) {
                el.draggable = false;
            }
            if (el.style) {
                el.style.opacity = '1';
            }
            dragState.dragPayload = null;
            clearDropFeedback(root, dragState);
        };
    }

    function getHalfSide(el, e) {
        if (!el || typeof el.getBoundingClientRect !== 'function') {
            return 'after';
        }
        const rect = el.getBoundingClientRect();
        const clientX = typeof e?.clientX === 'number' ? e.clientX : rect.left + rect.width;
        return clientX < rect.left + rect.width / 2 ? 'before' : 'after';
    }

    function makeMiniBtn(doc, text, onClick, primary = false, title = '', square = false) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = primary
            ? 'bt-mini-btn bt-mini-btn-primary'
            : `bt-mini-btn ${square ? 'bt-mini-btn-square' : ''}`.trim();
        b.textContent = text;
        if (title) {
            b.title = title;
        }
        b.addEventListener('click', (e) => {
            e.stopPropagation();
            onClick();
        });
        return b;
    }

    function makeIconBtn(doc, iconKind, onClick, title, actionName, danger = false) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = `bt-mini-btn bt-mini-btn-square ${danger ? 'bt-mini-btn-danger' : ''}`.trim();
        if (actionName) {
            b.dataset.action = actionName;
        }
        if (title) {
            b.title = title;
            b.setAttribute('aria-label', title);
        }
        b.appendChild(createActionIconSvg(doc, iconKind));
        b.addEventListener('click', (e) => {
            e.stopPropagation();
            onClick(e);
        });
        return b;
    }

    function createToolbarUI(options = {}) {
        const mountRoot = options.mountRoot || null;
        const doc =
            options.doc ||
            (mountRoot && mountRoot.ownerDocument) ||
            (typeof document !== 'undefined' ? document : null);
        const win =
            options.win ||
            (doc && doc.defaultView) ||
            (typeof window !== 'undefined' ? window : null);
        const customAdapter = options.adapter || null;
        const gmAddElement =
            typeof options.gmAddElement === 'function' ? options.gmAddElement : null;
        const callbacks = options.callbacks || {};

        const init = options.initialState || {};
        const initialLayout = Array.isArray(init.layout) ? init.layout : [];
        const firstFolder = initialLayout.find((n) => n && n.type === 'folder');

        const state = {
            url:
                init.url ||
                (win && win.location && win.location.href) ||
                'https://example.com/',
            packs: init.packs && typeof init.packs === 'object' ? { ...init.packs } : {},
            localScripts:
                init.localScripts && typeof init.localScripts === 'object'
                    ? { ...init.localScripts }
                    : {},
            layout: initialLayout,
            recents:
                init.recents && typeof init.recents === 'object' ? { ...init.recents } : {},
            settings: Core.normalizeSettings(init.settings),

            // Ephemeral UI state
            dockHoverExpanded: false,
            ephemeralDockExpanded: false,
            ephemeralDockSnapZone: null,
            openDropdownId: null,
            overflowExpandedFolders: new Set(),
            paletteOpen: false,
            paletteSubView: null,
            paletteReturnState: null,
            paletteQuery: '',
            paletteIndex: 0,
            paletteItems: [],
            managerOpen: false,
            settingsOpen: false,
            selectedFolderId:
                init.selectedFolderId !== undefined
                    ? init.selectedFolderId
                    : firstFolder
                      ? firstFolder.id
                      : null,
            addingFolderInline: false,
            renamingFolderId: null,
            editingLabelIndex: null,
            editingFolderItem: null,
            editingScriptId: null,
            editorOpen: false,
            editorReadOnly: false,
            editorReadOnlyScript: null,
            exportOpen: false,
            importOpen: false,
            openInfoId: null,
            recordingHotkey: false,
            pendingConfirm: null,
            mgrSearch: '',
            mgrOnlySite: false,
            toolbarOnlySite: false,
            dragState: {
                dragPayload: null,
                activeDropKey: null,
                activeDropStyle: null,
                activeHintKey: null,
                cancelTouchDrag: null,
            },
        };

        let toolbarHost = null;
        let toolbarShadow = null;
        let toolbarContainer = null;
        let toolbarMounted = false;
        let activeAdapter = null;
        let activeDockDrag = null;
        let dockSnapOverlay = null;
        let suppressNextHandleClick = false;
        let suppressHandleClickTimer = null;
        let dockHoverCollapseTimer = null;
        let folderHoverOpenTimer = null;
        let folderHoverCloseTimer = null;
        let pointerInToolbar = false;
        let suppressNextFolderPillClick = false;
        let lastTouchPointerAt = 0;
        let isRenderingToolbar = false;
        let wasDockExpanded = false;

        let overlayHost = null;
        let overlayShadow = null;
        let overlayEls = null;
        let toastTimer = null;
        let pendingPaletteScrollTop = null;
        let lastPaletteTouchAt = 0;
        let lastMgrTouchAt = 0;
        const activeTooltipSyncs = new Set();

        function isPaletteTouchInteraction() {
            return lastPaletteTouchAt > 0 && Date.now() - lastPaletteTouchAt < 700;
        }

        function isMgrTouchInteraction() {
            return lastMgrTouchAt > 0 && Date.now() - lastMgrTouchAt < 700;
        }

        function focusMgrSearchIfDesktop() {
            if (
                !state.managerOpen ||
                isMgrTouchInteraction() ||
                !overlayEls ||
                !overlayEls.mgrSearch ||
                typeof overlayEls.mgrSearch.focus !== 'function'
            ) {
                return;
            }
            try {
                overlayEls.mgrSearch.focus({ preventScroll: true });
            } catch {
                overlayEls.mgrSearch.focus();
            }
        }

        function selectManagerChip(chipScope) {
            const rawTerm = Core.stripSearchPrefix(state.mgrSearch, 'manager');
            const nextQuery =
                chipScope === 'all'
                    ? rawTerm
                    : rawTerm
                        ? `${chipScope}: ${rawTerm}`
                        : `${chipScope}:`;
            state.mgrSearch = nextQuery;
            if (overlayEls && overlayEls.mgrSearch) {
                overlayEls.mgrSearch.value = nextQuery;
            }
            renderManagerView();
            focusMgrSearchIfDesktop();
        }

        function renderSearchHelpPopover(popEl, surface, onSelectExample) {
            if (!popEl) {
                return;
            }
            clearNode(popEl);
            const hdr = doc.createElement('div');
            hdr.style.fontWeight = '600';
            hdr.style.marginBottom = '6px';
            hdr.textContent = 'Search Syntax (click an example)';
            popEl.appendChild(hdr);

            const defs = Core.getSearchNamespaces(surface);
            defs.forEach((ns) => {
                const row = doc.createElement('div');
                row.className = 'bt-search-help-row';

                const exBtn = doc.createElement('button');
                exBtn.type = 'button';
                exBtn.className = 'bt-search-help-ex';
                exBtn.dataset.helpExample = ns.example;
                exBtn.textContent = ns.example;
                exBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    onSelectExample(ns.example);
                });

                const desc = doc.createElement('span');
                desc.className = 'bt-subtitle';
                desc.textContent = ns.description;

                row.append(exBtn, desc);
                popEl.appendChild(row);
            });
        }

        function focusPaletteSearchIfDesktop() {
            if (
                !state.paletteOpen ||
                isPaletteTouchInteraction() ||
                !overlayEls ||
                !overlayEls.paletteSearch ||
                typeof overlayEls.paletteSearch.focus !== 'function'
            ) {
                return;
            }
            try {
                overlayEls.paletteSearch.focus({ preventScroll: true });
            } catch {
                overlayEls.paletteSearch.focus();
            }
        }

        function mountShadowStyles(shadowRoot, cssText) {
            if (!shadowRoot) {
                return;
            }
            const StyleSheetCtor =
                (win && win.CSSStyleSheet) ||
                (typeof CSSStyleSheet === 'function' ? CSSStyleSheet : null);
            if (
                typeof StyleSheetCtor === 'function' &&
                'adoptedStyleSheets' in shadowRoot &&
                Array.isArray(shadowRoot.adoptedStyleSheets)
            ) {
                try {
                    const sheet = new StyleSheetCtor();
                    if (typeof sheet.replaceSync === 'function') {
                        sheet.replaceSync(cssText);
                        shadowRoot.adoptedStyleSheets = [sheet];
                        return;
                    }
                } catch {}
            }
            try {
                const styleEl = doc.createElement('style');
                styleEl.textContent = cssText;
                shadowRoot.appendChild(styleEl);
                return;
            } catch {}
            if (typeof gmAddElement === 'function') {
                try {
                    gmAddElement(shadowRoot, 'style', { textContent: cssText });
                } catch {}
            }
        }

        function getScriptsMap() {
            return Core.buildScriptsMap(state.packs, state.localScripts);
        }

        function getCurrentOrigin() {
            return Core.getSiteOrigin(state.url);
        }

        function closeToolbarDropdown() {
            clearTimeout(folderHoverOpenTimer);
            folderHoverOpenTimer = null;
            clearTimeout(folderHoverCloseTimer);
            folderHoverCloseTimer = null;
            state.openDropdownId = null;
            state.overflowExpandedFolders.clear();
        }

        function cancelDockHoverCollapse() {
            clearTimeout(dockHoverCollapseTimer);
            dockHoverCollapseTimer = null;
        }

        function isPointerInsideToolbar() {
            if (pointerInToolbar) {
                return true;
            }
            try {
                return Boolean(
                    toolbarContainer &&
                        typeof toolbarContainer.matches === 'function' &&
                        toolbarContainer.matches(':hover')
                );
            } catch {
                return false;
            }
        }

        function scheduleDockHoverCollapse() {
            cancelDockHoverCollapse();
            if (
                activeDockDrag ||
                getDockExpandMode() === 'click' ||
                state.openDropdownId ||
                !state.dockHoverExpanded
            ) {
                return;
            }
            dockHoverCollapseTimer = setTimeout(() => {
                dockHoverCollapseTimer = null;
                if (
                    activeDockDrag ||
                    getDockExpandMode() === 'click' ||
                    state.openDropdownId
                ) {
                    return;
                }
                if (state.dockHoverExpanded) {
                    state.dockHoverExpanded = false;
                    renderToolbarView();
                }
            }, HOVER_COLLAPSE_DELAY_MS);
        }

        function attachDropdownHoverHandlers(triggerBtn, menuWrap, targetId) {
            const isRecentTouch = () => Date.now() - lastTouchPointerAt < 400;
            triggerBtn.addEventListener('mouseenter', () => {
                cancelDockHoverCollapse();
                if (!state.settings?.folderHoverOpen || activeDockDrag || isRecentTouch()) {
                    return;
                }
                clearTimeout(folderHoverCloseTimer);
                folderHoverCloseTimer = null;
                if (state.openDropdownId === targetId) {
                    return;
                }
                clearTimeout(folderHoverOpenTimer);
                folderHoverOpenTimer = setTimeout(() => {
                    folderHoverOpenTimer = null;
                    if (
                        !state.settings?.folderHoverOpen ||
                        activeDockDrag ||
                        isRecentTouch()
                    ) {
                        return;
                    }
                    if (state.openDropdownId !== targetId) {
                        if (targetId !== '__overflow__') {
                            state.overflowExpandedFolders.clear();
                        }
                        state.openDropdownId = targetId;
                        renderToolbarView();
                    }
                }, FOLDER_HOVER_INTENT_MS);
            });
            triggerBtn.addEventListener('mouseleave', () => {
                clearTimeout(folderHoverOpenTimer);
                folderHoverOpenTimer = null;
            });
            const containerWrap = menuWrap || triggerBtn;
            containerWrap.addEventListener('mouseleave', () => {
                clearTimeout(folderHoverOpenTimer);
                folderHoverOpenTimer = null;
                if (!state.settings?.folderHoverOpen || state.openDropdownId !== targetId) {
                    return;
                }
                clearTimeout(folderHoverCloseTimer);
                folderHoverCloseTimer = setTimeout(() => {
                    folderHoverCloseTimer = null;
                    if (state.openDropdownId === targetId) {
                        closeToolbarDropdown();
                        renderToolbarView();
                        if (!isPointerInsideToolbar()) {
                            scheduleDockHoverCollapse();
                        }
                    }
                }, FOLDER_CLOSE_GRACE_MS);
            });
            containerWrap.addEventListener('mouseenter', () => {
                cancelDockHoverCollapse();
                if (state.openDropdownId === targetId) {
                    clearTimeout(folderHoverCloseTimer);
                    folderHoverCloseTimer = null;
                }
            });
        }

        function getViewportSize() {
            return resolveViewportDimensions(win, doc, 1280, 720);
        }

        function getDockSnapZone() {
            const origin = getCurrentOrigin();
            const defaultZone = Core.DOCK_SNAP_ZONES.includes(state.settings?.dockDefaultPosition)
                ? state.settings.dockDefaultPosition
                : 'bottom-center';
            if (!origin) {
                return Core.DOCK_SNAP_ZONES.includes(state.ephemeralDockSnapZone)
                    ? state.ephemeralDockSnapZone
                    : defaultZone;
            }
            const siteZone = state.settings?.dockSitePositions?.[origin];
            return Core.DOCK_SNAP_ZONES.includes(siteZone) ? siteZone : defaultZone;
        }

        function getDockOrientationSetting() {
            const origin = getCurrentOrigin();
            const defaultOrientation = Core.DOCK_ORIENTATIONS.includes(
                state.settings?.dockOrientation
            )
                ? state.settings.dockOrientation
                : 'auto';
            if (!origin) {
                return defaultOrientation;
            }
            const siteOrientation = state.settings?.dockSiteOrientations?.[origin];
            return Core.DOCK_ORIENTATIONS.includes(siteOrientation)
                ? siteOrientation
                : defaultOrientation;
        }

        function resolveEffectiveDockOrientation(snapZone) {
            if (snapZone.endsWith('-center')) {
                return 'horizontal';
            }
            const configured = getDockOrientationSetting();
            if (configured === 'horizontal' || configured === 'vertical') {
                return configured;
            }
            const { vw, vh } = getViewportSize();
            return vh > vw ? 'vertical' : 'horizontal';
        }

        function getDockExpandMode() {
            const mode = state.settings?.dockExpandMode;
            return Core.DOCK_EXPAND_MODES.includes(mode) ? mode : 'both';
        }

        function isDockPinnedExpanded() {
            const origin = getCurrentOrigin();
            return origin
                ? state.settings?.dockSiteExpanded?.[origin] === true
                : state.ephemeralDockExpanded;
        }

        function isDockExpanded() {
            const mode = getDockExpandMode();
            if (mode === 'click') {
                return isDockPinnedExpanded();
            }
            if (mode === 'hover') {
                return Boolean(state.dockHoverExpanded);
            }
            return isDockPinnedExpanded() || Boolean(state.dockHoverExpanded);
        }

        function toggleDockPinnedExpanded() {
            if (getDockExpandMode() === 'hover') {
                return;
            }
            const origin = getCurrentOrigin();
            const nextExpanded = !isDockPinnedExpanded();
            if (!nextExpanded) {
                state.dockHoverExpanded = false;
                closeToolbarDropdown();
            }
            if (!origin) {
                state.ephemeralDockExpanded = nextExpanded;
                renderToolbarView();
                return;
            }
            const nextSettings = Core.normalizeSettings({
                ...state.settings,
                dockSiteExpanded: {
                    ...(state.settings?.dockSiteExpanded || {}),
                    [origin]: nextExpanded,
                },
            });
            emitStateChange({ settings: nextSettings });
            renderToolbarView();
        }

        function setDockSnapZone(zone) {
            if (!Core.DOCK_SNAP_ZONES.includes(zone)) {
                return;
            }
            const origin = getCurrentOrigin();
            if (!origin) {
                state.ephemeralDockSnapZone = zone;
                renderToolbarView();
                return;
            }
            const nextSettings = Core.normalizeSettings({
                ...state.settings,
                dockDefaultPosition: zone,
                dockSitePositions: {
                    ...(state.settings?.dockSitePositions || {}),
                    [origin]: zone,
                },
            });
            emitStateChange({ settings: nextSettings });
            renderToolbarView();
        }

        function setDockOrientation(orientation) {
            if (!Core.DOCK_ORIENTATIONS.includes(orientation)) {
                return;
            }
            const origin = getCurrentOrigin();
            const nextSiteOrientations = { ...(state.settings?.dockSiteOrientations || {}) };
            if (origin) {
                nextSiteOrientations[origin] = orientation;
            }
            const nextSettings = Core.normalizeSettings({
                ...state.settings,
                dockOrientation: orientation,
                dockSiteOrientations: nextSiteOrientations,
            });
            emitStateChange({ settings: nextSettings });
            renderAll();
        }

        function setDockExpandMode(mode) {
            if (!Core.DOCK_EXPAND_MODES.includes(mode)) {
                return;
            }
            if (mode === 'click') {
                state.dockHoverExpanded = false;
            }
            const nextSettings = Core.normalizeSettings({
                ...state.settings,
                dockExpandMode: mode,
            });
            emitStateChange({ settings: nextSettings });
            renderAll();
        }

        function setDockDefaultVisible(visible) {
            const nextSettings = Core.normalizeSettings({
                ...state.settings,
                dockDefaultVisible: Boolean(visible),
            });
            emitStateChange({ settings: nextSettings });
            renderAll();
        }

        function setBooleanSetting(key, value) {
            const nextSettings = Core.normalizeSettings({
                ...state.settings,
                [key]: Boolean(value),
            });
            emitStateChange({ settings: nextSettings });
            renderAll();
        }

        function toggleDockOnCurrentSite() {
            const origin = getCurrentOrigin();
            if (!origin) {
                showToast('Dock visibility per site requires an HTTP(S) origin.');
                return;
            }
            const nextSettings = Core.toggleDockSiteVisibility(state.settings, origin);
            const nextHidden = !Core.isDockVisibleOnOrigin(nextSettings, origin);
            emitStateChange({ settings: nextSettings });
            renderAll();
            showToast(
                nextHidden
                    ? `Dock hidden on ${getSiteBrand(state.url)}`
                    : `Dock shown on ${getSiteBrand(state.url)}`
            );
        }

        function clearDockSnapOverlay() {
            if (dockSnapOverlay && dockSnapOverlay.parentNode) {
                dockSnapOverlay.parentNode.removeChild(dockSnapOverlay);
            }
            dockSnapOverlay = null;
        }

        function showDockSnapOverlay(activeZone) {
            ensureOverlayMounted();
            if (!overlayShadow) {
                return;
            }
            if (!dockSnapOverlay) {
                dockSnapOverlay = doc.createElement('div');
                dockSnapOverlay.className = 'bt-dock-snap-overlay';
                for (const zone of Core.DOCK_SNAP_ZONES) {
                    const zoneEl = doc.createElement('div');
                    zoneEl.className = 'bt-dock-snap-zone';
                    zoneEl.dataset.snapZone = zone;
                    zoneEl.textContent = DOCK_SNAP_LABELS[zone] || zone;
                    dockSnapOverlay.appendChild(zoneEl);
                }
                overlayShadow.appendChild(dockSnapOverlay);
            }
            dockSnapOverlay.querySelectorAll('.bt-dock-snap-zone').forEach((zoneEl) => {
                const isMatch = zoneEl.dataset?.snapZone === activeZone;
                zoneEl.classList.toggle('bt-dock-snap-zone-active', isMatch);
            });
        }

        function attachDockHandleDrag(handleBtn) {
            handleBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (suppressNextHandleClick) {
                    suppressNextHandleClick = false;
                    return;
                }
                toggleDockPinnedExpanded();
            });

            handleBtn.addEventListener('pointerdown', (e) => {
                if (activeDockDrag) {
                    return;
                }
                if (e.pointerType === 'mouse' && typeof e.button === 'number' && e.button !== 0) {
                    return;
                }
                if (e.pointerType === 'touch') {
                    lastTouchPointerAt = Date.now();
                }
                suppressNextHandleClick = false;

                const pointerId = e.pointerId ?? null;
                const startX = typeof e.clientX === 'number' ? e.clientX : 0;
                const startY = typeof e.clientY === 'number' ? e.clientY : 0;
                const handledEvents = new WeakSet();

                if (typeof handleBtn.setPointerCapture === 'function' && pointerId !== null) {
                    try {
                        handleBtn.setPointerCapture(pointerId);
                    } catch {}
                }

                const cleanup = () => {
                    if (doc && typeof doc.removeEventListener === 'function') {
                        doc.removeEventListener('pointermove', onPointerMove);
                        doc.removeEventListener('pointerup', onPointerUp);
                        doc.removeEventListener('pointercancel', onPointerCancel);
                    }
                    handleBtn.removeEventListener('pointermove', onPointerMove);
                    handleBtn.removeEventListener('pointerup', onPointerUp);
                    handleBtn.removeEventListener('pointercancel', onPointerCancel);
                    if (
                        typeof handleBtn.releasePointerCapture === 'function' &&
                        pointerId !== null &&
                        typeof handleBtn.hasPointerCapture === 'function' &&
                        handleBtn.hasPointerCapture(pointerId)
                    ) {
                        try {
                            handleBtn.releasePointerCapture(pointerId);
                        } catch {}
                    }
                    handleBtn.classList.remove('bt-dock-handle-dragging');
                    clearDockSnapOverlay();
                    activeDockDrag = null;
                };

                const session = {
                    pointerId,
                    startX,
                    startY,
                    dragging: false,
                    targetZone: getDockSnapZone(),
                    cleanup,
                };
                activeDockDrag = session;

                const isMatchingPointer = (ev) =>
                    !ev ||
                    activeDockDrag !== session ||
                    handledEvents.has(ev) ||
                    (pointerId !== null &&
                        ev.pointerId !== undefined &&
                        ev.pointerId !== pointerId);

                const onPointerMove = (ev) => {
                    if (isMatchingPointer(ev)) {
                        return;
                    }
                    handledEvents.add(ev);
                    if (ev.pointerType === 'touch') {
                        lastTouchPointerAt = Date.now();
                    }
                    const clientX = typeof ev.clientX === 'number' ? ev.clientX : session.startX;
                    const clientY = typeof ev.clientY === 'number' ? ev.clientY : session.startY;
                    const dx = clientX - session.startX;
                    const dy = clientY - session.startY;

                    if (!session.dragging) {
                        if (Math.hypot(dx, dy) <= DRAG_THRESHOLD_PX) {
                            return;
                        }
                        session.dragging = true;
                        handleBtn.classList.add('bt-dock-handle-dragging');
                    }

                    if (typeof ev.preventDefault === 'function') {
                        ev.preventDefault();
                    }
                    const nextZone = resolveNearestSnapZone(win, doc, clientX, clientY);
                    session.targetZone = nextZone;
                    showDockSnapOverlay(nextZone);
                    if (!mountRoot && toolbarHost) {
                        applyDockPosition(toolbarHost, getDockSnapZone(), { dx, dy });
                    }
                };

                const onPointerUp = (ev) => {
                    if (isMatchingPointer(ev)) {
                        return;
                    }
                    handledEvents.add(ev);
                    if (ev.pointerType === 'touch') {
                        lastTouchPointerAt = Date.now();
                    }
                    const wasDragging = session.dragging;
                    const targetZone = session.targetZone;
                    cleanup();
                    if (wasDragging) {
                        suppressNextHandleClick = true;
                        clearTimeout(suppressHandleClickTimer);
                        suppressHandleClickTimer = setTimeout(() => {
                            suppressNextHandleClick = false;
                        }, 400);
                        if (!mountRoot && toolbarHost) {
                            applyDockPosition(toolbarHost, targetZone);
                        }
                        setDockSnapZone(targetZone);
                    }
                };

                const onPointerCancel = (ev) => {
                    if (isMatchingPointer(ev)) {
                        return;
                    }
                    handledEvents.add(ev);
                    cleanup();
                    if (!mountRoot && toolbarHost) {
                        applyDockPosition(toolbarHost, getDockSnapZone());
                    }
                };

                if (doc && typeof doc.addEventListener === 'function') {
                    doc.addEventListener('pointermove', onPointerMove);
                    doc.addEventListener('pointerup', onPointerUp);
                    doc.addEventListener('pointercancel', onPointerCancel);
                }
                handleBtn.addEventListener('pointermove', onPointerMove);
                handleBtn.addEventListener('pointerup', onPointerUp);
                handleBtn.addEventListener('pointercancel', onPointerCancel);
            });
        }

        function emitStateChange(partial) {
            Object.assign(state, partial);
            if (typeof callbacks.onStateChange === 'function') {
                callbacks.onStateChange(partial, {
                    url: state.url,
                    packs: state.packs,
                    localScripts: state.localScripts,
                    layout: state.layout,
                    recents: state.recents,
                    settings: state.settings,
                });
            }
        }

        function triggerRunScript(scriptId) {
            const scriptsMap = getScriptsMap();
            const script = scriptsMap[scriptId];
            if (!script) {
                return;
            }
            const nextRecents = {
                ...state.recents,
                [scriptId]: {
                    lastRunAt: Date.now(),
                    count: (state.recents[scriptId]?.count || 0) + 1,
                },
            };
            if (!state.settings?.keepFolderOpenAfterRun) {
                closeToolbarDropdown();
            }
            state.paletteOpen = false;
            emitStateChange({ recents: nextRecents });
            renderAll();
            if (typeof callbacks.onRunScript === 'function') {
                callbacks.onRunScript(scriptId, script);
            }
        }

        function ensureToolbarHostCreated() {
            if (toolbarHost) {
                return;
            }
            toolbarHost = doc.createElement('div');
            toolbarHost.id = 'userjs-bt-toolbar-host';
            toolbarShadow = toolbarHost.attachShadow({ mode: 'open' });

            mountShadowStyles(toolbarShadow, buildStyles());

            toolbarContainer = doc.createElement('div');
            toolbarContainer.id = 'bt-toolbar-container';
            toolbarContainer.addEventListener('mouseenter', () => {
                pointerInToolbar = true;
                cancelDockHoverCollapse();
                if (activeDockDrag || getDockExpandMode() === 'click') {
                    return;
                }
                if (Date.now() - lastTouchPointerAt < 400) {
                    return;
                }
                if (!state.dockHoverExpanded) {
                    state.dockHoverExpanded = true;
                    renderToolbarView();
                }
            });
            toolbarContainer.addEventListener('mouseleave', () => {
                pointerInToolbar = false;
                if (activeDockDrag || getDockExpandMode() === 'click') {
                    return;
                }
                if (state.openDropdownId) {
                    return;
                }
                scheduleDockHoverCollapse();
            });
            toolbarContainer.addEventListener('focusin', () => {
                if (isRenderingToolbar || activeDockDrag || getDockExpandMode() !== 'hover') {
                    return;
                }
                if (!state.dockHoverExpanded) {
                    state.dockHoverExpanded = true;
                    renderToolbarView();
                }
            });
            toolbarContainer.addEventListener('focusout', (e) => {
                if (isRenderingToolbar || activeDockDrag || getDockExpandMode() !== 'hover') {
                    return;
                }
                const nextTarget = e?.relatedTarget || null;
                if (nextTarget && toolbarContainer.contains(nextTarget)) {
                    return;
                }
                if (state.dockHoverExpanded) {
                    state.dockHoverExpanded = false;
                    closeToolbarDropdown();
                    renderToolbarView();
                }
            });
            toolbarShadow.appendChild(toolbarContainer);
        }

        function unmountToolbarHost() {
            pointerInToolbar = false;
            cancelDockHoverCollapse();
            closeToolbarDropdown();
            if (activeDockDrag && typeof activeDockDrag.cleanup === 'function') {
                activeDockDrag.cleanup();
            }
            wasDockExpanded = false;
            if (!toolbarHost) {
                toolbarMounted = false;
                return;
            }
            if (activeAdapter && typeof activeAdapter.unmount === 'function') {
                activeAdapter.unmount(doc, toolbarHost);
            } else if (typeof toolbarHost.remove === 'function') {
                toolbarHost.remove();
            } else if (toolbarHost.parentNode) {
                toolbarHost.parentNode.removeChild(toolbarHost);
            }
            toolbarMounted = false;
        }

        function measureRenderedSpan(el, axis) {
            if (!el) {
                return 0;
            }
            const offsetSpan =
                axis === 'vertical'
                    ? Number(el.offsetHeight) || 0
                    : Number(el.offsetWidth) || 0;
            if (offsetSpan <= 0) {
                return 0;
            }
            if (typeof el.getBoundingClientRect === 'function') {
                const rect = el.getBoundingClientRect();
                const rectSpan =
                    axis === 'vertical' ? Number(rect?.height) || 0 : Number(rect?.width) || 0;
                if (rectSpan > 0) {
                    return Math.ceil(rectSpan);
                }
            }
            return offsetSpan;
        }

        function estimateNodeSpan(node, axis) {
            if (axis === 'vertical') {
                return 26;
            }
            const label =
                node.type === 'folder'
                    ? `${node.name} ▾`
                    : `${node.displayLabel}${node.removed ? ' ⚠' : ''}`;
            return Math.max(48, Math.round(label.length * 7 + 22));
        }

        function createDockHandleButton(expanded, expandMode, hasRemoved) {
            const handleBtn = doc.createElement('button');
            handleBtn.type = 'button';
            handleBtn.className = 'bt-dock-handle';
            handleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
            handleBtn.setAttribute(
                'aria-label',
                `Bookmarklet Toolbar (${expanded ? 'expanded' : 'collapsed'}). Click to toggle, drag to move.`
            );
            handleBtn.title =
                expandMode === 'hover'
                    ? 'Bookmarklet Toolbar (drag to snap to any corner or edge)'
                    : 'Bookmarklet Toolbar (click to expand/collapse, drag to snap)';
            handleBtn.appendChild(createBookmarkBoltSvg(doc));
            if (hasRemoved) {
                const handleDot = doc.createElement('span');
                handleDot.className = 'bt-amber-dot';
                if (!expanded) {
                    handleDot.dataset.removedBadge = 'true';
                }
                handleBtn.appendChild(handleDot);
            }
            attachDockHandleDrag(handleBtn);
            return handleBtn;
        }

        function createDockPaletteButton(hasRemoved, animateItem) {
            const utilBtn = doc.createElement('button');
            utilBtn.type = 'button';
            utilBtn.className = animateItem
                ? 'bt-btn-util-dark bt-dock-anim-item'
                : 'bt-btn-util-dark';
            utilBtn.dataset.action = 'open-palette';
            utilBtn.title = `Open Command Palette (${state.settings.hotkey})`;
            utilBtn.setAttribute('aria-label', `Open Command Palette (${state.settings.hotkey})`);
            utilBtn.appendChild(createIconSvg(doc, 'command', { size: 14 }));
            if (hasRemoved) {
                const dot = doc.createElement('span');
                dot.className = 'bt-amber-dot';
                dot.dataset.removedBadge = 'true';
                utilBtn.appendChild(dot);
            }
            utilBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                openPalette();
            });
            return utilBtn;
        }

        function createDockDropdownScriptItem(item, extraClass = '') {
            const row = doc.createElement('button');
            row.type = 'button';
            row.className = [
                'bt-dropdown-item',
                item.removed ? 'bt-dropdown-item-removed' : '',
                extraClass,
            ]
                .filter(Boolean)
                .join(' ');
            row.dataset.scriptId = item.scriptId;
            row.title = item.removed
                ? `${item.script.name} (Removed from pack)`
                : item.script.description || item.script.name;
            if (item.removed) {
                row.classList.add('bt-inline-icon-wrap');
                row.append(item.displayLabel, createIconSvg(doc, 'warning', { size: 13 }));
            } else {
                row.textContent = item.displayLabel;
            }
            row.addEventListener('click', (e) => {
                e.stopPropagation();
                triggerRunScript(item.scriptId);
            });
            return row;
        }

        function createDockNodeControl(node, animateItem) {
            const animClass = animateItem ? ' bt-dock-anim-item' : '';
            if (node.type === 'script') {
                const btn = doc.createElement('button');
                btn.type = 'button';
                btn.className = `bt-btn-dark${node.removed ? ' bt-btn-dark-removed' : ''}${animClass}`;
                btn.dataset.scriptId = node.scriptId;
                btn.title = node.removed
                    ? `${node.script.name} (Removed from pack)`
                    : node.script.description || node.script.name;
                if (node.removed) {
                    btn.append(node.displayLabel, createIconSvg(doc, 'warning', { size: 13 }));
                } else {
                    btn.textContent = node.displayLabel;
                }
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    triggerRunScript(node.scriptId);
                });
                return { el: btn, menuWrap: null, triggerBtn: btn };
            }

            const wrap = doc.createElement('div');
            wrap.className = `bt-folder-wrap${animClass}`;

            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = 'bt-btn-dark';
            btn.dataset.folderId = node.id;
            btn.setAttribute('aria-expanded', state.openDropdownId === node.id ? 'true' : 'false');
            btn.append(
                node.name,
                createIconSvg(doc, 'chevron-down', { size: 12, className: 'bt-folder-chev' })
            );
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                clearTimeout(folderHoverOpenTimer);
                folderHoverOpenTimer = null;
                const nextId = state.openDropdownId === node.id ? null : node.id;
                closeToolbarDropdown();
                state.openDropdownId = nextId;
                renderToolbarView();
            });
            wrap.appendChild(btn);
            attachDropdownHoverHandlers(btn, wrap, node.id);
            return { el: wrap, menuWrap: wrap, triggerBtn: btn };
        }

        function createDockDropdownContainer(dropdownZone, effectiveOrientation) {
            const menu = doc.createElement('div');
            menu.className = getDropdownClasses(dropdownZone, effectiveOrientation);
            const scrollEl = doc.createElement('div');
            scrollEl.className = 'bt-dropdown-scroll';
            menu.appendChild(scrollEl);
            return { menu, scrollEl };
        }

        function createDockOverflowControl(overflowNodes, snapZone, effectiveOrientation, animateItem) {
            const animClass = animateItem ? ' bt-dock-anim-item' : '';
            const wrap = doc.createElement('div');
            wrap.className = `bt-overflow-wrap${animClass}`;

            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = 'bt-btn-dark bt-btn-overflow';
            btn.dataset.action = 'open-overflow';
            btn.textContent = 'More »';
            btn.title = `${overflowNodes.length} more items`;
            btn.setAttribute(
                'aria-expanded',
                state.openDropdownId === '__overflow__' ? 'true' : 'false'
            );
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                clearTimeout(folderHoverOpenTimer);
                folderHoverOpenTimer = null;
                if (state.openDropdownId === '__overflow__') {
                    closeToolbarDropdown();
                } else {
                    state.openDropdownId = '__overflow__';
                }
                renderToolbarView();
            });
            wrap.appendChild(btn);
            attachDropdownHoverHandlers(btn, wrap, '__overflow__');

            let openMenu = null;
            if (state.openDropdownId === '__overflow__') {
                const dropdownZone =
                    effectiveOrientation === 'vertical'
                        ? snapZone
                        : snapZone.endsWith('-right')
                          ? snapZone.replace('-right', '-left')
                          : snapZone.replace(/-(left|center)$/, '-right');
                const { menu, scrollEl } = createDockDropdownContainer(
                    dropdownZone,
                    effectiveOrientation
                );
                overflowNodes.forEach((node) => {
                    if (node.type === 'script') {
                        scrollEl.appendChild(createDockDropdownScriptItem(node));
                        return;
                    }
                    if (node.type === 'folder') {
                        const isFolderOpen = state.overflowExpandedFolders.has(node.id);
                        const folderGroup = doc.createElement('div');
                        folderGroup.className = 'bt-overflow-folder-group';
                        folderGroup.dataset.overflowFolderGroup = node.id;

                        const folderToggle = doc.createElement('button');
                        folderToggle.type = 'button';
                        folderToggle.className = 'bt-dropdown-item bt-overflow-folder-toggle';
                        folderToggle.dataset.overflowFolderId = node.id;
                        folderToggle.setAttribute('aria-expanded', isFolderOpen ? 'true' : 'false');

                        const nameSpan = doc.createElement('span');
                        nameSpan.className = 'bt-inline-icon-wrap';
                        nameSpan.append(createIconSvg(doc, 'folder', { size: 13 }), node.name);
                        const caretSpan = doc.createElement('span');
                        caretSpan.className = 'bt-overflow-caret';
                        caretSpan.appendChild(
                            createIconSvg(doc, isFolderOpen ? 'chevron-down' : 'chevron-right', {
                                size: 12,
                            })
                        );
                        folderToggle.append(nameSpan, caretSpan);

                        folderToggle.addEventListener('click', (e) => {
                            e.stopPropagation();
                            if (state.overflowExpandedFolders.has(node.id)) {
                                state.overflowExpandedFolders.delete(node.id);
                            } else {
                                state.overflowExpandedFolders.add(node.id);
                            }
                            renderToolbarView();
                        });
                        folderGroup.appendChild(folderToggle);

                        if (isFolderOpen) {
                            const itemsWrap = doc.createElement('div');
                            itemsWrap.className = 'bt-overflow-folder-items';
                            node.items.forEach((item) => {
                                itemsWrap.appendChild(
                                    createDockDropdownScriptItem(item, 'bt-overflow-subitem')
                                );
                            });
                            folderGroup.appendChild(itemsWrap);
                        }
                        scrollEl.appendChild(folderGroup);
                    }
                });
                wrap.appendChild(menu);
                openMenu = menu;
            }

            return { el: wrap, openMenu };
        }

        function fitItemsInBudget({ overhead, leadGap, itemGap, spans, moreSpan, budget }) {
            const totalWithoutMore =
                overhead +
                spans.reduce((acc, s, i) => acc + (i === 0 ? leadGap : itemGap) + s, 0);
            if (totalWithoutMore <= budget) {
                return spans.length;
            }
            let running = overhead;
            let count = 0;
            for (let i = 0; i < spans.length; i += 1) {
                const nextRunning = running + (i === 0 ? leadGap : itemGap) + spans[i];
                if (nextRunning + itemGap + moreSpan <= budget) {
                    running = nextRunning;
                    count = i + 1;
                } else {
                    break;
                }
            }
            return count;
        }

        function partitionDockOverflow({
            snapZone,
            effectiveOrientation,
            hasRemoved,
            handleBtn,
            utilBtn,
            headerEl,
            itemEntries,
            moreProbeEl,
        }) {
            if (itemEntries.length === 0) {
                return 0;
            }
            const { vw, vh } = getViewportSize();
            const dockPad = 10;
            const isVertical = effectiveOrientation === 'vertical';
            const axis = isVertical ? 'vertical' : 'horizontal';
            const spans = itemEntries.map(
                (entry) =>
                    measureRenderedSpan(entry.el, axis) || estimateNodeSpan(entry.node, axis)
            );

            if (isVertical) {
                const headerSpan = measureRenderedSpan(headerEl, 'vertical') || 26;
                return fitItemsInBudget({
                    overhead: dockPad + headerSpan + 6,
                    leadGap: 0,
                    itemGap: 4,
                    spans,
                    moreSpan: measureRenderedSpan(moreProbeEl, 'vertical') || 26,
                    budget: Math.max(120, vh - 32),
                });
            }

            const gap = 6;
            const utilSpan =
                measureRenderedSpan(utilBtn, 'horizontal') || (hasRemoved ? 40 : 30);
            const handleSpan = snapZone.endsWith('-center')
                ? 0
                : measureRenderedSpan(handleBtn, 'horizontal') || (hasRemoved ? 48 : 38);
            return fitItemsInBudget({
                overhead: dockPad + utilSpan + (handleSpan > 0 ? handleSpan + gap : 0),
                leadGap: gap,
                itemGap: gap,
                spans,
                moreSpan: measureRenderedSpan(moreProbeEl, 'horizontal') || 66,
                budget: Math.max(120, vw - 24),
            });
        }

        function mountDockLayout({
            isCenter,
            isTop,
            isRight,
            effectiveOrientation,
            handleBtn,
            utilBtn,
            itemEls,
            overflowEl,
        }) {
            clearNode(toolbarContainer);
            if (isCenter) {
                const anchorPill = doc.createElement('div');
                anchorPill.className = 'bt-dock-anchor-pill';
                anchorPill.appendChild(handleBtn);

                const itemsBar = doc.createElement('div');
                itemsBar.className = 'bt-dock-items-bar';
                itemsBar.append(utilBtn, ...itemEls);
                if (overflowEl) {
                    itemsBar.appendChild(overflowEl);
                }
                toolbarContainer.append(...(isTop ? [anchorPill, itemsBar] : [itemsBar, anchorPill]));
                return { headerEl: null };
            }

            if (effectiveOrientation === 'vertical') {
                const headerEl = doc.createElement('div');
                headerEl.className = `bt-dock-header ${isRight ? 'bt-dock-header-end' : 'bt-dock-header-start'}`;
                headerEl.append(...(isRight ? [utilBtn, handleBtn] : [handleBtn, utilBtn]));

                const verticalListEl = doc.createElement('div');
                verticalListEl.className = 'bt-dock-vertical-list';
                verticalListEl.append(...itemEls);
                if (overflowEl) {
                    verticalListEl.appendChild(overflowEl);
                }
                toolbarContainer.append(
                    ...(isTop ? [headerEl, verticalListEl] : [verticalListEl, headerEl])
                );
                return { headerEl };
            }

            if (isRight) {
                if (overflowEl) {
                    toolbarContainer.appendChild(overflowEl);
                }
                toolbarContainer.append(...itemEls, utilBtn, handleBtn);
            } else {
                toolbarContainer.append(handleBtn, utilBtn, ...itemEls);
                if (overflowEl) {
                    toolbarContainer.appendChild(overflowEl);
                }
            }
            return { headerEl: null };
        }

        function renderToolbarView() {
            if (!doc) {
                return;
            }
            const scriptsMap = getScriptsMap();
            const shouldMount = Core.shouldMountToolbar(
                state.layout,
                scriptsMap,
                state.url,
                state.settings
            );
            if (!shouldMount) {
                closeToolbarDropdown();
                state.dockHoverExpanded = false;
                unmountToolbarHost();
                return;
            }

            ensureToolbarHostCreated();

            const nextAdapter =
                customAdapter ||
                (Adapters && typeof Adapters.resolveMountAdapter === 'function'
                    ? Adapters.resolveMountAdapter(state.url, doc)
                    : null);
            activeAdapter = nextAdapter;

            if (mountRoot && !customAdapter) {
                if (toolbarHost.parentNode !== mountRoot) {
                    mountRoot.appendChild(toolbarHost);
                }
                toolbarMounted = true;
            } else if (activeAdapter && typeof activeAdapter.mount === 'function') {
                toolbarMounted = Boolean(activeAdapter.mount(doc, toolbarHost));
            } else {
                const fallbackParent = doc.body || doc.documentElement;
                if (fallbackParent && toolbarHost.parentNode !== fallbackParent) {
                    fallbackParent.appendChild(toolbarHost);
                }
                toolbarMounted = Boolean(toolbarHost.parentNode);
            }

            if (toolbarMounted && typeof callbacks.onAdapterMount === 'function') {
                callbacks.onAdapterMount(toolbarHost, activeAdapter);
            }

            const snapZone = getDockSnapZone();
            if (!mountRoot) {
                applyDockPosition(toolbarHost, snapZone);
            }

            const effectiveOrientation = resolveEffectiveDockOrientation(snapZone);
            const isCenter = snapZone.endsWith('-center');
            const isRight = snapZone.endsWith('-right');
            const isTop = snapZone.startsWith('top-');
            const expanded = isDockExpanded();
            const expandMode = getDockExpandMode();
            const hasRemoved = Core.hasRemovedPlacedScript(state.layout, scriptsMap);
            const animateExpand = expanded && !wasDockExpanded;

            isRenderingToolbar = true;
            try {
                clearNode(toolbarContainer);
                const containerClasses = ['bt-toolbar-dock'];
                if (isCenter) {
                    containerClasses.push('bt-dock-center', `bt-dock-${snapZone}`);
                } else {
                    containerClasses.push(
                        'bt-dock-corner',
                        `bt-dock-${effectiveOrientation}`,
                        isRight ? 'bt-dock-side-right' : 'bt-dock-side-left',
                        isTop ? 'bt-dock-edge-top' : 'bt-dock-edge-bottom'
                    );
                }
                if (!expanded) {
                    containerClasses.push('bt-toolbar-dock-collapsed');
                }
                toolbarContainer.className = containerClasses.join(' ');
                if (toolbarContainer.dataset) {
                    toolbarContainer.dataset.snapZone = snapZone;
                    toolbarContainer.dataset.orientation = effectiveOrientation;
                }

                const handleBtn = createDockHandleButton(expanded, expandMode, hasRemoved);

                if (!expanded) {
                    closeToolbarDropdown();
                    if (isCenter) {
                        const anchorPill = doc.createElement('div');
                        anchorPill.className = 'bt-dock-anchor-pill';
                        anchorPill.appendChild(handleBtn);
                        toolbarContainer.appendChild(anchorPill);
                    } else if (effectiveOrientation === 'vertical') {
                        const headerEl = doc.createElement('div');
                        headerEl.className = `bt-dock-header ${isRight ? 'bt-dock-header-end' : 'bt-dock-header-start'}`;
                        headerEl.appendChild(handleBtn);
                        toolbarContainer.appendChild(headerEl);
                    } else {
                        toolbarContainer.appendChild(handleBtn);
                    }
                    return;
                }

                const visibleNodes = Core.getVisibleLayoutForUrl(
                    state.layout,
                    scriptsMap,
                    state.url
                );
                const animateCornerItems = !isCenter;
                const utilBtn = createDockPaletteButton(
                    hasRemoved,
                    animateCornerItems
                );
                const itemEntries = visibleNodes.map((node) => ({
                    node,
                    ...createDockNodeControl(node, animateCornerItems),
                }));

                const moreProbeEl = doc.createElement('div');
                moreProbeEl.className = 'bt-overflow-wrap';
                const moreProbeBtn = doc.createElement('button');
                moreProbeBtn.type = 'button';
                moreProbeBtn.className = 'bt-btn-dark bt-btn-overflow';
                moreProbeBtn.textContent = 'More »';
                moreProbeEl.appendChild(moreProbeBtn);

                const { headerEl: measureHeader } = mountDockLayout({
                    isCenter,
                    isTop,
                    isRight,
                    effectiveOrientation,
                    handleBtn,
                    utilBtn,
                    itemEls: itemEntries.map((e) => e.el),
                    overflowEl: moreProbeEl,
                });

                const visibleCount = partitionDockOverflow({
                    snapZone,
                    effectiveOrientation,
                    hasRemoved,
                    handleBtn,
                    utilBtn,
                    headerEl: measureHeader,
                    itemEntries,
                    moreProbeEl,
                });

                const shownEntries = itemEntries.slice(0, visibleCount);
                const overflowNodes = itemEntries.slice(visibleCount).map((e) => e.node);

                if (
                    state.openDropdownId === '__overflow__' &&
                    overflowNodes.length === 0
                ) {
                    closeToolbarDropdown();
                } else if (
                    state.openDropdownId &&
                    state.openDropdownId !== '__overflow__' &&
                    !shownEntries.some(
                        (e) => e.node.type === 'folder' && e.node.id === state.openDropdownId
                    )
                ) {
                    closeToolbarDropdown();
                }

                const openMenus = [];
                shownEntries.forEach((entry) => {
                    if (
                        entry.node.type === 'folder' &&
                        entry.menuWrap &&
                        state.openDropdownId === entry.node.id
                    ) {
                        const { menu, scrollEl } = createDockDropdownContainer(
                            snapZone,
                            effectiveOrientation
                        );
                        entry.node.items.forEach((item) => {
                            scrollEl.appendChild(createDockDropdownScriptItem(item));
                        });
                        entry.menuWrap.appendChild(menu);
                        openMenus.push(menu);
                    }
                });

                let overflowEl = null;
                if (overflowNodes.length > 0) {
                    const overflowCtrl = createDockOverflowControl(
                        overflowNodes,
                        snapZone,
                        effectiveOrientation,
                        animateCornerItems
                    );
                    overflowEl = overflowCtrl.el;
                    if (overflowCtrl.openMenu) {
                        openMenus.push(overflowCtrl.openMenu);
                    }
                }

                mountDockLayout({
                    isCenter,
                    isTop,
                    isRight,
                    effectiveOrientation,
                    handleBtn,
                    utilBtn,
                    itemEls: shownEntries.map((entry) => entry.el),
                    overflowEl,
                });

                openMenus.forEach((menu) => clampDropdownToViewport(menu, win, doc));
                if (animateExpand) {
                    toolbarContainer.classList.add('bt-dock-animate-expand');
                }
            } finally {
                wasDockExpanded = expanded;
                isRenderingToolbar = false;
            }
        }

        function ensureOverlayMounted() {
            if (!doc) {
                return;
            }
            if (!overlayHost) {
                overlayHost = doc.createElement('div');
                overlayHost.id = 'userjs-bt-overlay-host';
                if (!overlayHost.style || typeof overlayHost.style !== 'object') {
                    overlayHost.style = {};
                }
                overlayHost.style.position = 'fixed';
                overlayHost.style.inset = '0';
                overlayHost.style.zIndex = '2147483645';
                overlayHost.style.pointerEvents = 'none';
                overlayShadow = overlayHost.attachShadow({ mode: 'open' });

                mountShadowStyles(overlayShadow, buildStyles());

                overlayEls = buildOverlaySkeleton(overlayShadow);
            }

            const parent = mountRoot || doc.body || doc.documentElement;
            if (parent && overlayHost.parentNode !== parent) {
                parent.appendChild(overlayHost);
            }
        }

        function buildOverlaySkeleton(root) {
            const toast = doc.createElement('div');
            toast.id = 'toast';
            toast.className = 'bt-toast hidden';
            root.appendChild(toast);

            // 1. Command Palette Backdrop
            const paletteBackdrop = doc.createElement('div');
            paletteBackdrop.id = 'palette-backdrop';
            paletteBackdrop.className = 'bt-backdrop bt-backdrop-top hidden';
            paletteBackdrop.addEventListener('click', (e) => {
                if (e.target === paletteBackdrop) {
                    state.paletteOpen = false;
                    state.paletteSubView = null;
                    state.paletteReturnState = null;
                    pendingPaletteScrollTop = null;
                    state.openInfoId = null;
                    state.openInfoTriggerEl = null;
                    renderPaletteView();
                } else if (state.openInfoId) {
                    state.openInfoId = null;
                    state.openInfoTriggerEl = null;
                    renderPaletteView();
                }
            });

            const paletteModal = doc.createElement('div');
            paletteModal.className = 'bt-modal';

            const paletteSearchRow = doc.createElement('div');
            paletteSearchRow.className = 'bt-palette-search-row';
            const cmdIcon = doc.createElement('span');
            cmdIcon.className = 'bt-badge bt-inline-icon-wrap';
            cmdIcon.appendChild(createIconSvg(doc, 'command', { size: 14 }));
            const paletteSearch = doc.createElement('input');
            paletteSearch.id = 'palette-search';
            paletteSearch.type = 'text';
            paletteSearch.placeholder = 'Search scripts, commands, or settings…';
            paletteSearch.className = 'bt-palette-input';
            applyNoAutocomplete(paletteSearch, { disableTextCorrection: true });
            const paletteSearchHelpBtn = doc.createElement('button');
            paletteSearchHelpBtn.id = 'palette-search-help';
            paletteSearchHelpBtn.type = 'button';
            paletteSearchHelpBtn.className = 'bt-help-btn';
            paletteSearchHelpBtn.title = 'Search syntax help';
            paletteSearchHelpBtn.setAttribute('aria-label', 'Search syntax help');
            paletteSearchHelpBtn.appendChild(createIconSvg(doc, 'help', { size: 14 }));
            paletteSearchHelpBtn.addEventListener('pointerdown', (e) => {
                lastPaletteTouchAt = e && e.pointerType === 'touch' ? Date.now() : 0;
            });
            paletteSearchHelpBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const opening = state.openInfoId !== 'palette-search-help';
                state.openInfoId = opening ? 'palette-search-help' : null;
                state.openInfoTriggerEl = opening ? paletteSearchHelpBtn : null;
                renderPaletteView();
            });

            const paletteClose = doc.createElement('button');
            paletteClose.id = 'palette-close';
            paletteClose.type = 'button';
            paletteClose.className = 'bt-close-btn';
            paletteClose.title = 'Close (Esc)';
            paletteClose.setAttribute('aria-label', 'Close');
            paletteClose.appendChild(createIconSvg(doc, 'close', { size: 14 }));
            paletteClose.addEventListener('click', () => {
                state.paletteOpen = false;
                state.paletteSubView = null;
                state.paletteReturnState = null;
                pendingPaletteScrollTop = null;
                if (state.openInfoId === 'palette-search-help') {
                    state.openInfoId = null;
                    state.openInfoTriggerEl = null;
                }
                renderPaletteView();
            });
            paletteSearchRow.append(cmdIcon, paletteSearch, paletteSearchHelpBtn, paletteClose);

            const paletteSearchHelpPopover = doc.createElement('div');
            paletteSearchHelpPopover.id = 'palette-search-help-popover';
            paletteSearchHelpPopover.className = 'bt-popover bt-search-help-popover hidden';
            paletteSearchHelpPopover.addEventListener('pointerdown', (e) => {
                lastPaletteTouchAt = e && e.pointerType === 'touch' ? Date.now() : 0;
            });
            paletteSearchHelpPopover.addEventListener('click', (e) => e.stopPropagation());

            const paletteChips = doc.createElement('div');
            paletteChips.id = 'palette-chips';
            paletteChips.className = 'bt-palette-chips';
            paletteChips.addEventListener('pointerdown', (e) => {
                lastPaletteTouchAt = e && e.pointerType === 'touch' ? Date.now() : 0;
            });
            for (const chipDef of [
                { scope: 'all', label: 'All' },
                { scope: 'scripts', label: 'Scripts' },
                { scope: 'commands', label: 'Commands' },
                { scope: 'settings', label: 'Settings' },
            ]) {
                const chipBtn = doc.createElement('button');
                chipBtn.type = 'button';
                chipBtn.className = 'bt-palette-chip';
                chipBtn.dataset.chipScope = chipDef.scope;
                chipBtn.textContent = chipDef.label;
                chipBtn.addEventListener('click', () => selectPaletteChip(chipDef.scope));
                paletteChips.appendChild(chipBtn);
            }

            const paletteList = doc.createElement('div');
            paletteList.id = 'palette-list';
            paletteList.className = 'bt-palette-list';
            paletteList.addEventListener('pointerdown', (e) => {
                lastPaletteTouchAt = e && e.pointerType === 'touch' ? Date.now() : 0;
            });

            const paletteFooter = doc.createElement('div');
            paletteFooter.className = 'bt-palette-footer';
            const paletteHint = doc.createElement('span');
            paletteHint.textContent = '↑/↓ navigate • Enter run';

            const paletteFooterActions = doc.createElement('div');
            paletteFooterActions.className = 'bt-row-wrap';

            const paletteOpenManager = doc.createElement('button');
            paletteOpenManager.id = 'palette-open-manager';
            paletteOpenManager.type = 'button';
            paletteOpenManager.className = 'bt-action-btn';
            const paletteManagerText = doc.createElement('span');
            paletteManagerText.textContent = 'Manager';
            const paletteRemovedDot = doc.createElement('span');
            paletteRemovedDot.id = 'palette-removed-dot';
            paletteRemovedDot.className = 'bt-amber-dot hidden';
            paletteOpenManager.append(paletteManagerText, paletteRemovedDot);
            paletteOpenManager.addEventListener('click', () => {
                openManager();
            });

            const paletteOpenSettings = doc.createElement('button');
            paletteOpenSettings.id = 'palette-open-settings';
            paletteOpenSettings.type = 'button';
            paletteOpenSettings.className = 'bt-action-btn bt-gear-btn bt-inline-icon-wrap';
            setIconLabel(paletteOpenSettings, doc, 'settings', 'Settings', { size: 14 });
            paletteOpenSettings.addEventListener('click', () => {
                openSettings();
            });

            paletteFooterActions.append(paletteOpenManager, paletteOpenSettings);
            paletteFooter.append(paletteHint, paletteFooterActions);

            paletteModal.append(
                paletteSearchRow,
                paletteChips,
                paletteSearchHelpPopover,
                paletteList,
                paletteFooter
            );
            paletteBackdrop.appendChild(paletteModal);
            root.appendChild(paletteBackdrop);

            paletteSearch.addEventListener('input', (e) => {
                state.paletteQuery = e.target.value || '';
                state.paletteIndex = 0;
                pendingPaletteScrollTop = 0;
                renderPaletteView();
            });
            paletteSearch.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    lastPaletteTouchAt = 0;
                    if (state.openInfoId === 'palette-search-help') {
                        state.openInfoId = null;
                        state.openInfoTriggerEl = null;
                        renderPaletteView();
                        return;
                    }
                    if (state.paletteSubView) {
                        exitPaletteSubView();
                    } else {
                        state.paletteOpen = false;
                        state.paletteReturnState = null;
                        pendingPaletteScrollTop = null;
                        renderPaletteView();
                    }
                    return;
                }
                handlePaletteNavigationKey(e);
            });

            // 2. Manager Backdrop
            const managerBackdrop = doc.createElement('div');
            managerBackdrop.id = 'manager-backdrop';
            managerBackdrop.className = 'bt-backdrop bt-backdrop-top hidden';
            managerBackdrop.addEventListener('click', (e) => {
                if (e.target === managerBackdrop) {
                    state.managerOpen = false;
                    state.openInfoId = null;
                    state.openInfoTriggerEl = null;
                    state.recordingHotkey = false;
                    renderManagerView();
                } else if (state.openInfoId) {
                    state.openInfoId = null;
                    state.openInfoTriggerEl = null;
                    renderManagerView();
                }
            });

            const managerModal = doc.createElement('div');
            managerModal.className = 'bt-modal bt-modal-lg';

            const managerHeader = doc.createElement('div');
            managerHeader.className = 'bt-modal-header';

            const hdrTop = doc.createElement('div');
            hdrTop.className = 'bt-row-start-between';
            const hdrTitleBlock = doc.createElement('div');
            const hdrTitle = doc.createElement('div');
            hdrTitle.className = 'bt-title';
            hdrTitle.textContent = 'Bookmarklet Toolbar — Manager';
            const hdrSub = doc.createElement('div');
            hdrSub.className = 'bt-subtitle';
            hdrSub.textContent =
                'Drag scripts by their handle into Toolbar or Folders, or star a card to pin.';
            hdrTitleBlock.append(hdrTitle, hdrSub);

            const hdrTopActions = doc.createElement('div');
            hdrTopActions.className = 'bt-row-wrap';

            const btnNewLocal = doc.createElement('button');
            btnNewLocal.id = 'btn-new-local';
            btnNewLocal.type = 'button';
            btnNewLocal.className = 'bt-action-btn bt-action-btn-primary bt-inline-icon-wrap';
            setIconLabel(btnNewLocal, doc, 'plus', 'New Local Script', { size: 13 });
            btnNewLocal.addEventListener('click', () => openEditorModal(null));

            const btnManagerSettings = doc.createElement('button');
            btnManagerSettings.id = 'btn-manager-settings';
            btnManagerSettings.type = 'button';
            btnManagerSettings.className = 'bt-action-btn bt-gear-btn bt-inline-icon-wrap';
            setIconLabel(btnManagerSettings, doc, 'settings', 'Settings', { size: 14 });
            btnManagerSettings.addEventListener('click', (e) => {
                e.stopPropagation();
                openSettings();
            });

            const managerClose = doc.createElement('button');
            managerClose.id = 'manager-close';
            managerClose.type = 'button';
            managerClose.className = 'bt-close-btn';
            managerClose.title = 'Close (Esc)';
            managerClose.setAttribute('aria-label', 'Close');
            managerClose.appendChild(createIconSvg(doc, 'close', { size: 14 }));
            managerClose.addEventListener('click', () => {
                state.managerOpen = false;
                state.openInfoId = null;
                state.openInfoTriggerEl = null;
                state.recordingHotkey = false;
                renderManagerView();
            });
            hdrTopActions.append(btnNewLocal, btnManagerSettings, managerClose);
            hdrTop.append(hdrTitleBlock, hdrTopActions);
            managerHeader.append(hdrTop);

            const managerBody = doc.createElement('div');
            managerBody.className = 'bt-manager-body';
            managerBody.addEventListener('scroll', () => {
                if (state.openInfoId !== null) {
                    state.openInfoId = null;
                    state.openInfoTriggerEl = null;
                    renderManagerView();
                } else if (activeTooltipSyncs.size > 0) {
                    activeTooltipSyncs.forEach((fn) => fn());
                }
            });

            const stickySection = doc.createElement('div');
            stickySection.className = 'bt-sticky-section';
            const stickyTopRow = doc.createElement('div');
            stickyTopRow.className = 'bt-row-between bt-row-wrap';
            const stickyTitleWrap = doc.createElement('div');
            stickyTitleWrap.className = 'bt-row-wrap';
            const stickyLabel = doc.createElement('span');
            stickyLabel.className = 'bt-section-label';
            stickyLabel.textContent = 'Toolbar Layout';
            const toolbarOnlySite = doc.createElement('button');
            toolbarOnlySite.id = 'toolbar-only-site';
            toolbarOnlySite.type = 'button';
            toolbarOnlySite.className = 'bt-site-toggle bt-inline-icon-wrap';
            toolbarOnlySite.setAttribute('aria-pressed', 'false');
            setIconLabel(toolbarOnlySite, doc, 'globe', 'Matches this page', { size: 12 });
            toolbarOnlySite.addEventListener('click', () => {
                state.toolbarOnlySite = !state.toolbarOnlySite;
                renderManagerView();
            });
            stickyTitleWrap.append(stickyLabel, toolbarOnlySite);
            const dragHint = doc.createElement('span');
            dragHint.id = 'drag-hint';
            dragHint.className = 'bt-hint-muted';
            dragHint.textContent = DEFAULT_DRAG_HINT;
            stickyTopRow.append(stickyTitleWrap, dragHint);

            const toolbarStrip = doc.createElement('div');
            toolbarStrip.id = 'toolbar-strip';
            toolbarStrip.className = 'bt-toolbar-strip';

            const folderDrawer = doc.createElement('div');
            folderDrawer.id = 'folder-drawer';
            folderDrawer.className = 'bt-folder-drawer hidden';

            stickySection.append(stickyTopRow, toolbarStrip, folderDrawer);

            const librarySection = doc.createElement('div');
            librarySection.className = 'bt-library-section';
            librarySection.addEventListener('scroll', () => {
                if (state.openInfoId !== null) {
                    state.openInfoId = null;
                    state.openInfoTriggerEl = null;
                    renderManagerView();
                } else if (activeTooltipSyncs.size > 0) {
                    activeTooltipSyncs.forEach((fn) => fn());
                }
            });

            const libHeader = doc.createElement('div');
            libHeader.className = 'bt-library-header bt-row-between bt-row-wrap';

            const libLeft = doc.createElement('div');
            libLeft.className = 'bt-row-wrap';

            const libTitle = doc.createElement('span');
            libTitle.className = 'bt-section-label';
            libTitle.textContent = 'Library';
            libLeft.appendChild(libTitle);

            const libRight = doc.createElement('div');
            libRight.className = 'bt-row-nowrap';
            libRight.style.flex = '1 1 240px';
            libRight.style.minWidth = '0';

            const mgrSearch = doc.createElement('input');
            mgrSearch.id = 'mgr-search';
            mgrSearch.type = 'text';
            mgrSearch.placeholder = 'Search name, label, id, @match, folder:, pack:, author:…';
            mgrSearch.className = 'bt-input bt-mgr-search';
            applyNoAutocomplete(mgrSearch, { disableTextCorrection: true });
            mgrSearch.addEventListener('input', (e) => {
                state.mgrSearch = e.target.value || '';
                renderManagerView();
            });

            const mgrSearchHelpBtn = doc.createElement('button');
            mgrSearchHelpBtn.id = 'mgr-search-help';
            mgrSearchHelpBtn.type = 'button';
            mgrSearchHelpBtn.className = 'bt-help-btn';
            mgrSearchHelpBtn.title = 'Search syntax help';
            mgrSearchHelpBtn.setAttribute('aria-label', 'Search syntax help');
            mgrSearchHelpBtn.appendChild(createIconSvg(doc, 'help', { size: 14 }));
            mgrSearchHelpBtn.addEventListener('pointerdown', (e) => {
                lastMgrTouchAt = e && e.pointerType === 'touch' ? Date.now() : 0;
            });
            mgrSearchHelpBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const opening = state.openInfoId !== 'mgr-search-help';
                state.openInfoId = opening ? 'mgr-search-help' : null;
                state.openInfoTriggerEl = opening ? mgrSearchHelpBtn : null;
                renderManagerView();
            });

            libRight.append(mgrSearch, mgrSearchHelpBtn);
            libHeader.append(libLeft, libRight);

            const mgrChips = doc.createElement('div');
            mgrChips.id = 'mgr-chips';
            mgrChips.className = 'bt-chips-row';
            mgrChips.addEventListener('pointerdown', (e) => {
                lastMgrTouchAt = e && e.pointerType === 'touch' ? Date.now() : 0;
            });
            for (const chipDef of [
                { scope: 'all', label: 'All' },
                { scope: 'pinned', label: 'Pinned' },
                { scope: 'folder', label: 'In Folders' },
                { scope: 'local', label: 'Local' },
                { scope: 'unplaced', label: 'Unplaced' },
            ]) {
                const chipBtn = doc.createElement('button');
                chipBtn.type = 'button';
                chipBtn.className = 'bt-palette-chip';
                chipBtn.dataset.mgrChip = chipDef.scope;
                chipBtn.textContent = chipDef.label;
                chipBtn.addEventListener('click', () => selectManagerChip(chipDef.scope));
                mgrChips.appendChild(chipBtn);
            }
            const chipDivider = doc.createElement('span');
            chipDivider.className = 'bt-chip-divider';
            mgrChips.appendChild(chipDivider);

            const mgrOnlySite = doc.createElement('button');
            mgrOnlySite.id = 'mgr-only-site';
            mgrOnlySite.type = 'button';
            mgrOnlySite.className = 'bt-site-toggle bt-inline-icon-wrap';
            mgrOnlySite.setAttribute('aria-pressed', 'false');
            setIconLabel(mgrOnlySite, doc, 'globe', 'Matches this page', { size: 13 });
            mgrOnlySite.addEventListener('click', () => {
                state.mgrOnlySite = !state.mgrOnlySite;
                renderManagerView();
            });
            mgrChips.appendChild(mgrOnlySite);

            const packInfoPopover = doc.createElement('div');
            packInfoPopover.id = 'pack-info-popover';
            packInfoPopover.className = 'bt-popover bt-pack-popover hidden';
            packInfoPopover.addEventListener('click', (e) => e.stopPropagation());

            const mgrSearchHelpPopover = doc.createElement('div');
            mgrSearchHelpPopover.id = 'mgr-search-help-popover';
            mgrSearchHelpPopover.className = 'bt-popover bt-search-help-popover hidden';
            mgrSearchHelpPopover.addEventListener('pointerdown', (e) => {
                lastMgrTouchAt = e && e.pointerType === 'touch' ? Date.now() : 0;
            });
            mgrSearchHelpPopover.addEventListener('click', (e) => e.stopPropagation());

            const libraryGrid = doc.createElement('div');
            libraryGrid.id = 'library-grid';
            libraryGrid.className = 'bt-library-grid';

            librarySection.append(
                libHeader,
                mgrChips,
                packInfoPopover,
                mgrSearchHelpPopover,
                libraryGrid
            );
            managerBody.append(stickySection, librarySection);
            managerModal.append(managerHeader, managerBody);
            managerBackdrop.appendChild(managerModal);
            root.appendChild(managerBackdrop);

            // 2b. Standalone Settings Modal
            const settingsBackdrop = doc.createElement('div');
            settingsBackdrop.id = 'settings-backdrop';
            settingsBackdrop.className = 'bt-backdrop bt-backdrop-sub hidden';
            settingsBackdrop.addEventListener('click', (e) => {
                if (e.target === settingsBackdrop) {
                    state.recordingHotkey = false;
                    closeSettings();
                }
            });

            const settingsModal = doc.createElement('div');
            settingsModal.className = 'bt-modal bt-modal-settings';
            const settingsHeader = doc.createElement('div');
            settingsHeader.className = 'bt-modal-header bt-row-between';
            const settingsTitle = doc.createElement('div');
            settingsTitle.className = 'bt-title';
            settingsTitle.textContent = 'Bookmarklet Toolbar — Settings';
            const settingsClose = doc.createElement('button');
            settingsClose.id = 'settings-close';
            settingsClose.type = 'button';
            settingsClose.className = 'bt-close-btn';
            settingsClose.title = 'Close (Esc)';
            settingsClose.setAttribute('aria-label', 'Close');
            settingsClose.appendChild(createIconSvg(doc, 'close', { size: 14 }));
            settingsClose.addEventListener('click', () => {
                state.recordingHotkey = false;
                closeSettings();
            });
            settingsHeader.append(settingsTitle, settingsClose);

            const settingsBody = doc.createElement('div');
            settingsBody.className = 'bt-form-body';

            function createSegmentedControl({
                labelText,
                groupId,
                ariaLabel,
                items,
                dataKey,
                onSelect,
            }) {
                const wrap = doc.createElement('div');
                wrap.className = 'bt-row-between bt-row-wrap';
                const labelEl = doc.createElement('span');
                labelEl.className = 'bt-label';
                labelEl.textContent = labelText;
                const groupEl = doc.createElement('div');
                groupEl.id = groupId;
                groupEl.className = 'bt-segmented';
                groupEl.setAttribute('role', 'group');
                groupEl.setAttribute('aria-label', ariaLabel);

                const buttons = {};
                items.forEach(({ id, label, title }) => {
                    const btn = doc.createElement('button');
                    btn.type = 'button';
                    btn.className = 'bt-segmented-btn';
                    btn.dataset[dataKey] = id;
                    btn.textContent = label;
                    if (title) {
                        btn.title = title;
                    }
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        onSelect(id);
                    });
                    buttons[id] = btn;
                    groupEl.appendChild(btn);
                });
                wrap.append(labelEl, groupEl);
                return { wrap, buttons };
            }

            // Section 1: Shortcut
            const secShortcut = doc.createElement('div');
            secShortcut.className = 'bt-settings-section';
            const secShortcutLbl = doc.createElement('span');
            secShortcutLbl.className = 'bt-section-label';
            secShortcutLbl.textContent = 'Command Palette';
            const btnHotkeyRecord = doc.createElement('button');
            btnHotkeyRecord.id = 'btn-hotkey-record';
            btnHotkeyRecord.type = 'button';
            btnHotkeyRecord.className = 'bt-action-btn';
            btnHotkeyRecord.title =
                'Click and press a key combination to change Command Palette shortcut';
            btnHotkeyRecord.addEventListener('click', (e) => {
                e.stopPropagation();
                state.recordingHotkey = !state.recordingHotkey;
                renderSettingsView();
            });
            secShortcut.append(secShortcutLbl, btnHotkeyRecord);

            // Section 2: Dock Behavior
            const secDock = doc.createElement('div');
            secDock.className = 'bt-settings-section';
            const secDockLbl = doc.createElement('span');
            secDockLbl.className = 'bt-section-label';
            secDockLbl.textContent = 'Dock Behavior';

            const { wrap: dockModeWrap, buttons: dockModeButtons } = createSegmentedControl({
                labelText: 'Dock expand:',
                groupId: 'dock-expand-mode-group',
                ariaLabel: 'Dock expand mode',
                items: [
                    { id: 'both', label: 'Hover + Click', title: 'Expand on hover (desktop) or click/tap' },
                    { id: 'click', label: 'Click', title: 'Expand only on click/tap' },
                ],
                dataKey: 'dockExpandMode',
                onSelect: setDockExpandMode,
            });

            const { wrap: dockOrientationWrap, buttons: dockOrientationButtons } =
                createSegmentedControl({
                    labelText: 'Orientation:',
                    groupId: 'dock-orientation-group',
                    ariaLabel: 'Dock orientation',
                    items: [
                        { id: 'auto', label: 'Auto', title: 'Auto (vertical on portrait corners)' },
                        { id: 'horizontal', label: 'Horiz', title: 'Horizontal bar' },
                        { id: 'vertical', label: 'Vert', title: 'Vertical column (corners)' },
                    ],
                    dataKey: 'dockOrientation',
                    onSelect: setDockOrientation,
                });

            const { wrap: dockDefaultVisWrap, buttons: dockDefaultVisibleButtons } =
                createSegmentedControl({
                    labelText: 'Default visibility:',
                    groupId: 'dock-default-visible-group',
                    ariaLabel: 'Default dock visibility',
                    items: [
                        { id: 'true', label: 'Shown', title: 'Show collapsed dock by default on matched sites' },
                        { id: 'false', label: 'Hidden', title: 'Hide dock by default unless enabled per site' },
                    ],
                    dataKey: 'dockDefaultVisible',
                    onSelect: (val) => setDockDefaultVisible(val === 'true'),
                });

            const siteVisRow = doc.createElement('div');
            siteVisRow.className = 'bt-row-between bt-row-wrap';
            const settingsSiteStatus = doc.createElement('span');
            settingsSiteStatus.id = 'settings-site-status';
            settingsSiteStatus.className = 'bt-subtitle';
            settingsSiteStatus.style.marginTop = '0';
            const btnToggleDockSite = doc.createElement('button');
            btnToggleDockSite.id = 'btn-toggle-dock-site';
            btnToggleDockSite.type = 'button';
            btnToggleDockSite.className = 'bt-action-btn';
            btnToggleDockSite.dataset.action = 'toggle-dock-site';
            btnToggleDockSite.textContent = 'Hide dock on this site';
            btnToggleDockSite.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleDockOnCurrentSite();
            });
            siteVisRow.append(settingsSiteStatus, btnToggleDockSite);
            const dockScopeNote = doc.createElement('span');
            dockScopeNote.className = 'bt-subtitle';
            dockScopeNote.style.marginTop = '0';
            dockScopeNote.textContent =
                'All settings save automatically; dock position and per-site visibility are remembered per site.';
            secDock.append(
                secDockLbl,
                dockModeWrap,
                dockOrientationWrap,
                dockDefaultVisWrap,
                siteVisRow,
                dockScopeNote
            );

            // Section 3: Toolbar Folders & More »
            const secFolders = doc.createElement('div');
            secFolders.className = 'bt-settings-section';
            const secFoldersLbl = doc.createElement('span');
            secFoldersLbl.className = 'bt-section-label';
            secFoldersLbl.textContent = 'Folders & Overflow';

            const lblFolderHover = doc.createElement('label');
            lblFolderHover.className = 'bt-checkbox-label';
            const chkFolderHoverOpen = doc.createElement('input');
            chkFolderHoverOpen.id = 'chk-folder-hover-open';
            chkFolderHoverOpen.type = 'checkbox';
            chkFolderHoverOpen.addEventListener('change', (e) => {
                setBooleanSetting('folderHoverOpen', Boolean(e.target.checked));
            });
            const spanFolderHover = doc.createElement('span');
            spanFolderHover.textContent = 'Open folders & More » on hover';
            lblFolderHover.append(chkFolderHoverOpen, spanFolderHover);

            const lblKeepFolderOpen = doc.createElement('label');
            lblKeepFolderOpen.className = 'bt-checkbox-label';
            const chkKeepFolderOpen = doc.createElement('input');
            chkKeepFolderOpen.id = 'chk-keep-folder-open';
            chkKeepFolderOpen.type = 'checkbox';
            chkKeepFolderOpen.addEventListener('change', (e) => {
                setBooleanSetting('keepFolderOpenAfterRun', Boolean(e.target.checked));
            });
            const spanKeepFolderOpen = doc.createElement('span');
            spanKeepFolderOpen.textContent = 'Keep folder & More » open after running a script';
            lblKeepFolderOpen.append(chkKeepFolderOpen, spanKeepFolderOpen);

            secFolders.append(secFoldersLbl, lblFolderHover, lblKeepFolderOpen);

            // Section 4: Backup & Restore
            const secBackup = doc.createElement('div');
            secBackup.className = 'bt-settings-section';
            const secBackupLbl = doc.createElement('span');
            secBackupLbl.className = 'bt-section-label';
            secBackupLbl.textContent = 'Backup & Restore';
            const backupRow = doc.createElement('div');
            backupRow.className = 'bt-row-wrap';
            const btnExportOpen = doc.createElement('button');
            btnExportOpen.id = 'btn-export-open';
            btnExportOpen.type = 'button';
            btnExportOpen.className = 'bt-action-btn';
            btnExportOpen.textContent = 'Export';
            btnExportOpen.addEventListener('click', () => openExportModal());

            const btnImportOpen = doc.createElement('button');
            btnImportOpen.id = 'btn-import-open';
            btnImportOpen.type = 'button';
            btnImportOpen.className = 'bt-action-btn';
            btnImportOpen.textContent = 'Import';
            btnImportOpen.addEventListener('click', () => openImportModal());
            backupRow.append(btnExportOpen, btnImportOpen);
            secBackup.append(secBackupLbl, backupRow);

            settingsBody.append(secShortcut, secDock, secFolders, secBackup);
            settingsModal.append(settingsHeader, settingsBody);
            settingsBackdrop.appendChild(settingsModal);
            root.appendChild(settingsBackdrop);

            // 3. Local Script Editor Modal
            const editorBackdrop = doc.createElement('div');
            editorBackdrop.id = 'editor-backdrop';
            editorBackdrop.className = 'bt-backdrop bt-backdrop-sub hidden';
            const editorModal = doc.createElement('div');
            editorModal.className = 'bt-modal';
            const editorHeader = doc.createElement('div');
            editorHeader.className = 'bt-modal-header bt-row-between';
            const editorTitle = doc.createElement('div');
            editorTitle.id = 'editor-title';
            editorTitle.className = 'bt-title';
            editorTitle.textContent = 'Add Local Script';
            const editorClose = doc.createElement('button');
            editorClose.id = 'editor-close';
            editorClose.type = 'button';
            editorClose.className = 'bt-close-btn';
            editorClose.title = 'Close (Esc)';
            editorClose.setAttribute('aria-label', 'Close');
            editorClose.appendChild(createIconSvg(doc, 'close', { size: 14 }));
            editorClose.addEventListener('click', () => closeEditorModal());
            editorHeader.append(editorTitle, editorClose);

            const editorForm = doc.createElement('form');
            editorForm.id = 'editor-form';
            editorForm.className = 'bt-form-body';
            applyNoAutocomplete(editorForm);

            const nameField = doc.createElement('div');
            nameField.className = 'bt-field';
            const nameLabel = doc.createElement('label');
            nameLabel.className = 'bt-label';
            nameLabel.textContent = 'Name';
            const edName = doc.createElement('input');
            edName.id = 'ed-name';
            edName.type = 'text';
            edName.placeholder = 'e.g. Copy Release MBID';
            edName.className = 'bt-input';
            applyNoAutocomplete(edName);
            nameField.append(nameLabel, edName);

            const labelField = doc.createElement('div');
            labelField.className = 'bt-field';
            const shortLabel = doc.createElement('label');
            shortLabel.className = 'bt-label';
            shortLabel.textContent = 'Short label (optional)';
            const edLabel = doc.createElement('input');
            edLabel.id = 'ed-label';
            edLabel.type = 'text';
            edLabel.placeholder = 'e.g. Copy MBID (used on Toolbar & Folders)';
            edLabel.className = 'bt-input';
            applyNoAutocomplete(edLabel);
            labelField.append(shortLabel, edLabel);

            const descField = doc.createElement('div');
            descField.className = 'bt-field';
            const descLabel = doc.createElement('label');
            descLabel.className = 'bt-label';
            descLabel.textContent = 'Description (optional)';
            const edDesc = doc.createElement('input');
            edDesc.id = 'ed-desc';
            edDesc.type = 'text';
            edDesc.placeholder = 'Short summary shown in Command Palette and ⓘ popover';
            edDesc.className = 'bt-input';
            applyNoAutocomplete(edDesc);
            descField.append(descLabel, edDesc);

            const matchField = doc.createElement('div');
            matchField.className = 'bt-field';
            const matchHeader = doc.createElement('div');
            matchHeader.className = 'bt-row-between bt-row-wrap';
            const matchLabel = doc.createElement('label');
            matchLabel.className = 'bt-label';
            matchLabel.style.whiteSpace = 'nowrap';
            matchLabel.textContent = 'Match patterns (1 per line)';
            const matchBtns = doc.createElement('div');
            matchBtns.className = 'bt-row-wrap';

            const edFillCurrent = doc.createElement('button');
            edFillCurrent.id = 'ed-fill-current';
            edFillCurrent.type = 'button';
            edFillCurrent.className = 'bt-mini-btn';
            edFillCurrent.textContent = 'Prefill current site';
            edFillCurrent.addEventListener('click', () => {
                edMatch.value = getCurrentOriginPattern(state.url);
            });

            const edFillAll = doc.createElement('button');
            edFillAll.id = 'ed-fill-all';
            edFillAll.type = 'button';
            edFillAll.className = 'bt-mini-btn';
            edFillAll.textContent = 'Prefill all sites';
            edFillAll.addEventListener('click', () => {
                edMatch.value = '*://*/*';
            });

            const edDocsLink = doc.createElement('a');
            edDocsLink.href = 'https://violentmonkey.github.io/api/matching/';
            edDocsLink.target = '_blank';
            edDocsLink.rel = 'noreferrer';
            edDocsLink.className = 'bt-ext-link';
            setIconLabel(edDocsLink, doc, 'external-link', '@match docs', {
                size: 12,
                iconPos: 'right',
            });
            edDocsLink.style.color = 'var(--bt-link)';

            matchBtns.append(edFillCurrent, edFillAll, edDocsLink);
            matchHeader.append(matchLabel, matchBtns);

            const edMatch = doc.createElement('textarea');
            edMatch.id = 'ed-match';
            edMatch.rows = 2;
            edMatch.className = 'bt-textarea';
            applyNoAutocomplete(edMatch, { disableTextCorrection: true });
            matchField.append(matchHeader, edMatch);

            const codeField = doc.createElement('div');
            codeField.className = 'bt-field';
            const codeLabel = doc.createElement('label');
            codeLabel.className = 'bt-label';
            codeLabel.textContent = 'Code (raw JS or javascript:... bookmarklet URL)';
            const edCode = doc.createElement('textarea');
            edCode.id = 'ed-code';
            edCode.rows = 4;
            edCode.placeholder = 'javascript:(()=>{ ... })();';
            edCode.className = 'bt-textarea';
            applyNoAutocomplete(edCode, { disableTextCorrection: true });
            codeField.append(codeLabel, edCode);

            const editorError = doc.createElement('div');
            editorError.id = 'editor-error';
            editorError.className = 'bt-hint-blocked hidden';

            const editorFooter = doc.createElement('div');
            editorFooter.className = 'bt-row-between bt-row-wrap';
            editorFooter.style.gap = '10px';
            const editorRoNote = doc.createElement('span');
            editorRoNote.id = 'editor-ro-note';
            editorRoNote.className = 'bt-subtitle hidden';
            editorRoNote.textContent =
                'Bundled pack script (read-only). Duplicate to customize.';

            const editorFooterActions = doc.createElement('div');
            editorFooterActions.style.display = 'flex';
            editorFooterActions.style.gap = '8px';
            editorFooterActions.style.marginLeft = 'auto';

            const edCopyCode = doc.createElement('button');
            edCopyCode.id = 'ed-copy-code';
            edCopyCode.type = 'button';
            edCopyCode.className = 'bt-action-btn hidden';
            edCopyCode.textContent = 'Copy code';
            edCopyCode.addEventListener('click', () => {
                const codeText = String(edCode.value || '');
                const clipboard = win?.navigator?.clipboard;
                if (clipboard && typeof clipboard.writeText === 'function') {
                    Promise.resolve(clipboard.writeText(codeText))
                        .then(() => showToast('Copied script code to clipboard'))
                        .catch(() => showToast('Failed to copy script code'));
                    return;
                }
                if (typeof edCode.select === 'function' && doc && typeof doc.execCommand === 'function') {
                    edCode.select();
                    if (doc.execCommand('copy')) {
                        showToast('Copied script code to clipboard');
                        return;
                    }
                }
                showToast('Clipboard API unavailable');
            });

            const edDuplicateLocal = doc.createElement('button');
            edDuplicateLocal.id = 'ed-duplicate-local';
            edDuplicateLocal.type = 'button';
            edDuplicateLocal.className = 'bt-action-btn bt-action-btn-primary hidden';
            edDuplicateLocal.textContent = 'Duplicate as Local';
            edDuplicateLocal.addEventListener('click', () => {
                const packScript = state.editorReadOnlyScript;
                if (!packScript) {
                    return;
                }
                if (packScript.removed) {
                    closeEditorModal();
                    convertRemovedPackScript(packScript);
                    return;
                }
                duplicatePackScriptToEditor(packScript);
            });

            const edSubmit = doc.createElement('button');
            edSubmit.id = 'ed-save';
            edSubmit.type = 'submit';
            edSubmit.className = 'bt-action-btn bt-action-btn-primary';
            edSubmit.textContent = 'Save';

            editorFooterActions.append(edCopyCode, edDuplicateLocal, edSubmit);
            editorFooter.append(editorRoNote, editorFooterActions);

            editorForm.append(nameField, labelField, descField, matchField, codeField, editorError, editorFooter);
            editorForm.addEventListener('submit', (e) => {
                e.preventDefault();
                saveEditorForm();
            });
            editorModal.append(editorHeader, editorForm);
            editorBackdrop.appendChild(editorModal);
            root.appendChild(editorBackdrop);

            // 4. In-UI Delete Confirmation Modal
            const confirmBackdrop = doc.createElement('div');
            confirmBackdrop.id = 'confirm-backdrop';
            confirmBackdrop.className = 'bt-backdrop bt-backdrop-sub hidden';
            const confirmModal = doc.createElement('div');
            confirmModal.className = 'bt-modal bt-modal-sm';
            const confirmHeader = doc.createElement('div');
            confirmHeader.className = 'bt-modal-header bt-row-between';
            const confirmTitle = doc.createElement('div');
            confirmTitle.id = 'confirm-title';
            confirmTitle.className = 'bt-title';
            confirmTitle.textContent = 'Confirm Delete';
            const confirmClose = doc.createElement('button');
            confirmClose.id = 'confirm-close';
            confirmClose.type = 'button';
            confirmClose.className = 'bt-close-btn';
            confirmClose.title = 'Cancel (Esc)';
            confirmClose.setAttribute('aria-label', 'Cancel');
            confirmClose.appendChild(createIconSvg(doc, 'close', { size: 14 }));
            confirmClose.addEventListener('click', () => closeConfirmModal());
            confirmHeader.append(confirmTitle, confirmClose);

            const confirmBody = doc.createElement('div');
            confirmBody.className = 'bt-form-body';
            const confirmMessage = doc.createElement('p');
            confirmMessage.id = 'confirm-message';
            confirmMessage.className = 'bt-subtitle';
            confirmMessage.style.margin = '0';
            const confirmFooter = doc.createElement('div');
            confirmFooter.style.display = 'flex';
            confirmFooter.style.justifyContent = 'flex-end';
            confirmFooter.style.gap = '8px';
            const confirmCancel = doc.createElement('button');
            confirmCancel.id = 'confirm-cancel';
            confirmCancel.type = 'button';
            confirmCancel.className = 'bt-action-btn';
            confirmCancel.textContent = 'Cancel';
            confirmCancel.addEventListener('click', () => closeConfirmModal());
            const confirmAction = doc.createElement('button');
            confirmAction.id = 'confirm-action';
            confirmAction.type = 'button';
            confirmAction.className = 'bt-action-btn bt-action-btn-danger';
            confirmAction.textContent = 'Delete';
            confirmAction.addEventListener('click', () => {
                const fn = state.pendingConfirm;
                closeConfirmModal();
                if (typeof fn === 'function') {
                    fn();
                }
            });
            confirmFooter.append(confirmCancel, confirmAction);
            confirmBody.append(confirmMessage, confirmFooter);
            confirmModal.append(confirmHeader, confirmBody);
            confirmBackdrop.appendChild(confirmModal);
            root.appendChild(confirmBackdrop);

            // 5. Export Modal
            const exportBackdrop = doc.createElement('div');
            exportBackdrop.id = 'export-backdrop';
            exportBackdrop.className = 'bt-backdrop bt-backdrop-sub hidden';
            const exportModal = doc.createElement('div');
            exportModal.className = 'bt-modal';
            const exportHeader = doc.createElement('div');
            exportHeader.className = 'bt-modal-header bt-row-between';
            const exportTitle = doc.createElement('div');
            exportTitle.className = 'bt-title';
            exportTitle.textContent = 'Export Backup (.json)';
            const exportClose = doc.createElement('button');
            exportClose.id = 'export-close';
            exportClose.type = 'button';
            exportClose.className = 'bt-close-btn';
            exportClose.title = 'Close (Esc)';
            exportClose.setAttribute('aria-label', 'Close');
            exportClose.appendChild(createIconSvg(doc, 'close', { size: 14 }));
            exportClose.addEventListener('click', () => closeExportModal());
            exportHeader.append(exportTitle, exportClose);

            const exportBody = doc.createElement('div');
            exportBody.className = 'bt-form-body';
            const exportDesc = doc.createElement('div');
            exportDesc.className = 'bt-subtitle';
            exportDesc.textContent =
                'Exports your Local Scripts and Toolbar Layout (pack code is excluded so backups stay clean).';
            const exportPreview = doc.createElement('textarea');
            exportPreview.id = 'export-preview';
            exportPreview.readOnly = true;
            exportPreview.rows = 7;
            exportPreview.className = 'bt-textarea';
            applyNoAutocomplete(exportPreview, { disableTextCorrection: true });

            const exportFooter = doc.createElement('div');
            exportFooter.className = 'bt-row-between bt-row-wrap';
            const exportFeedback = doc.createElement('span');
            exportFeedback.id = 'export-feedback';
            exportFeedback.className = 'bt-subtitle';
            const exportBtns = doc.createElement('div');
            exportBtns.className = 'bt-row-wrap';
            const exportCopy = doc.createElement('button');
            exportCopy.id = 'export-copy';
            exportCopy.type = 'button';
            exportCopy.className = 'bt-action-btn';
            exportCopy.textContent = 'Copy JSON';
            exportCopy.addEventListener('click', () => copyExportJson());
            const exportDownload = doc.createElement('button');
            exportDownload.id = 'export-download';
            exportDownload.type = 'button';
            exportDownload.className = 'bt-action-btn bt-action-btn-primary';
            exportDownload.textContent = 'Download .json';
            exportDownload.addEventListener('click', () => downloadExportJson());
            exportBtns.append(exportCopy, exportDownload);
            exportFooter.append(exportFeedback, exportBtns);
            exportBody.append(exportDesc, exportPreview, exportFooter);
            exportModal.append(exportHeader, exportBody);
            exportBackdrop.appendChild(exportModal);
            root.appendChild(exportBackdrop);

            // 6. Import Modal
            const importBackdrop = doc.createElement('div');
            importBackdrop.id = 'import-backdrop';
            importBackdrop.className = 'bt-backdrop bt-backdrop-sub hidden';
            const importModal = doc.createElement('div');
            importModal.className = 'bt-modal';
            const importHeader = doc.createElement('div');
            importHeader.className = 'bt-modal-header bt-row-between';
            const importTitle = doc.createElement('div');
            importTitle.className = 'bt-title';
            importTitle.textContent = 'Import Backup (.json)';
            const importClose = doc.createElement('button');
            importClose.id = 'import-close';
            importClose.type = 'button';
            importClose.className = 'bt-close-btn';
            importClose.title = 'Close (Esc)';
            importClose.setAttribute('aria-label', 'Close');
            importClose.appendChild(createIconSvg(doc, 'close', { size: 14 }));
            importClose.addEventListener('click', () => closeImportModal());
            importHeader.append(importTitle, importClose);

            const importBody = doc.createElement('div');
            importBody.className = 'bt-form-body';
            const importDesc = doc.createElement('div');
            importDesc.className = 'bt-subtitle';
            importDesc.textContent =
                'Replaces your current Local Scripts and Toolbar Layout.';

            const importText = doc.createElement('textarea');
            importText.id = 'import-text';
            importText.rows = 7;
            importText.placeholder = '{"version": 1, "scripts": {...}, "layout": [...]}';
            importText.className = 'bt-textarea';
            applyNoAutocomplete(importText, { disableTextCorrection: true });

            const importError = doc.createElement('div');
            importError.id = 'import-error';
            importError.className = 'bt-hint-blocked hidden';

            const importFooter = doc.createElement('div');
            importFooter.className = 'bt-row-between bt-row-wrap';
            const importInputBtns = doc.createElement('div');
            importInputBtns.className = 'bt-row-wrap';
            const importPasteClipboard = doc.createElement('button');
            importPasteClipboard.id = 'import-paste-clipboard';
            importPasteClipboard.type = 'button';
            importPasteClipboard.className = 'bt-action-btn';
            importPasteClipboard.textContent = 'Paste Clipboard';
            importPasteClipboard.addEventListener('click', async () => {
                importError.classList.add('hidden');
                try {
                    const text = await navigator.clipboard.readText();
                    importText.value = text;
                } catch {
                    importError.textContent =
                        'Clipboard read blocked — click inside the box below and press Ctrl+V.';
                    importError.classList.remove('hidden');
                    if (typeof importText.focus === 'function') {
                        importText.focus();
                    }
                }
            });
            const importChooseFile = doc.createElement('button');
            importChooseFile.id = 'import-choose-file';
            importChooseFile.type = 'button';
            importChooseFile.className = 'bt-action-btn';
            importChooseFile.textContent = 'Choose File…';
            const importFileInput = doc.createElement('input');
            importFileInput.id = 'import-file-input';
            importFileInput.type = 'file';
            importFileInput.accept = '.json,application/json';
            importFileInput.className = 'hidden';
            importChooseFile.addEventListener('click', () => {
                if (typeof importFileInput.click === 'function') {
                    importFileInput.click();
                }
            });
            importFileInput.addEventListener('change', (e) => {
                const file = e.target.files && e.target.files[0];
                if (file && typeof file.text === 'function') {
                    file.text().then((txt) => {
                        importText.value = txt;
                    });
                }
            });
            importInputBtns.append(importPasteClipboard, importChooseFile, importFileInput);

            const importApply = doc.createElement('button');
            importApply.id = 'import-apply';
            importApply.type = 'button';
            importApply.className = 'bt-action-btn bt-action-btn-primary';
            importApply.textContent = 'Import & Replace';
            importApply.addEventListener('click', () => applyImportedJson(importText.value));
            importFooter.append(importInputBtns, importApply);

            importBody.append(importDesc, importText, importError, importFooter);
            importModal.append(importHeader, importBody);
            importBackdrop.appendChild(importModal);
            root.appendChild(importBackdrop);

            // Shadow Root keydown handler (supports Escape hierarchy and Hotkey Recorder)
            root.addEventListener('keydown', handleKeydown);

            // Isolate printable/editable input keystrokes from host-page global listeners (#1)
            const isEditableShadowTarget = (e) => {
                const path = typeof e?.composedPath === 'function' ? e.composedPath() : [];
                const target = e?.target || path[0] || null;
                if (!target) {
                    return false;
                }
                if (target.isContentEditable === true) {
                    return true;
                }
                const tag = String(target.tagName || '').toUpperCase();
                return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
            };
            for (const keyEventName of ['keydown', 'keyup', 'keypress']) {
                root.addEventListener(keyEventName, (e) => {
                    if (isEditableShadowTarget(e)) {
                        e.stopPropagation();
                    }
                });
            }

            return {
                toast,
                paletteBackdrop,
                paletteSearch,
                paletteSearchHelpBtn,
                paletteSearchHelpPopover,
                paletteChips,
                paletteList,
                paletteHint,
                paletteRemovedDot,
                managerBackdrop,
                managerBody,
                stickySection,
                settingsBackdrop,
                btnHotkeyRecord,
                dockModeButtons,
                dockOrientationButtons,
                dockDefaultVisibleButtons,
                settingsSiteStatus,
                btnToggleDockSite,
                chkFolderHoverOpen,
                chkKeepFolderOpen,
                toolbarStrip,
                toolbarOnlySite,
                folderDrawer,
                packInfoPopover,
                mgrSearch,
                mgrSearchHelpBtn,
                mgrSearchHelpPopover,
                mgrChips,
                mgrOnlySite,
                librarySection,
                libraryGrid,
                editorBackdrop,
                editorTitle,
                edName,
                edLabel,
                edDesc,
                edMatchBtns: matchBtns,
                edMatch,
                edCode,
                edSave: edSubmit,
                edCopyCode,
                edDuplicateLocal,
                editorRoNote,
                editorError,
                confirmBackdrop,
                confirmTitle,
                confirmMessage,
                confirmAction,
                exportBackdrop,
                exportPreview,
                exportFeedback,
                importBackdrop,
                importText,
                importError,
            };
        }

        function handleKeydown(e) {
            if (state.recordingHotkey) {
                e.preventDefault();
                e.stopPropagation();
                if (e.key === 'Escape') {
                    state.recordingHotkey = false;
                    renderSettingsView();
                    return;
                }
                const combo = Core.formatHotkeyEvent(e);
                if (combo) {
                    state.recordingHotkey = false;
                    emitStateChange({
                        settings: { ...state.settings, hotkey: combo },
                    });
                    renderAll();
                    showToast(`Command Palette shortcut set to ${combo}`);
                }
                return;
            }

            if (e.key === 'Escape') {
                if (state.pendingConfirm) {
                    e.preventDefault();
                    e.stopPropagation();
                    closeConfirmModal();
                    return;
                }
                if (state.editorOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    closeEditorModal();
                    return;
                }
                if (state.exportOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    closeExportModal();
                    return;
                }
                if (state.importOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    closeImportModal();
                    return;
                }
                if (state.settingsOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    closeSettings();
                    return;
                }
                if (
                    state.addingFolderInline ||
                    state.renamingFolderId !== null ||
                    state.editingLabelIndex !== null ||
                    state.editingFolderItem !== null
                ) {
                    e.preventDefault();
                    e.stopPropagation();
                    state.addingFolderInline = false;
                    state.renamingFolderId = null;
                    state.editingLabelIndex = null;
                    state.editingFolderItem = null;
                    renderManagerView();
                    return;
                }
                if (state.openInfoId) {
                    e.preventDefault();
                    e.stopPropagation();
                    state.openInfoId = null;
                    state.openInfoTriggerEl = null;
                    renderAll();
                    return;
                }
                if (state.paletteOpen && state.paletteSubView) {
                    e.preventDefault();
                    e.stopPropagation();
                    lastPaletteTouchAt = 0;
                    exitPaletteSubView();
                    return;
                }
                if (
                    state.paletteOpen ||
                    state.managerOpen ||
                    state.openDropdownId ||
                    state.openInfoId
                ) {
                    e.preventDefault();
                    e.stopPropagation();
                    state.paletteOpen = false;
                    state.paletteSubView = null;
                    state.paletteReturnState = null;
                    pendingPaletteScrollTop = null;
                    state.managerOpen = false;
                    closeToolbarDropdown();
                    state.openInfoId = null;
                    state.openInfoTriggerEl = null;
                    renderAll();
                }
                return;
            }

            handlePaletteNavigationKey(e);
        }

        function isPaletteModalExclusiveOpen() {
            return (
                state.paletteOpen &&
                !state.recordingHotkey &&
                !state.pendingConfirm &&
                !state.editorOpen &&
                !state.exportOpen &&
                !state.importOpen &&
                !state.settingsOpen &&
                !state.managerOpen
            );
        }

        function handlePaletteNavigationKey(e) {
            if (!isPaletteModalExclusiveOpen() || e.altKey) {
                return false;
            }
            const list = state.paletteItems || [];
            const searchEl = overlayEls?.paletteSearch;
            const searchFocused = Boolean(searchEl && e.target === searchEl);
            const hasSearchValue = Boolean(searchEl && String(searchEl.value || '') !== '');

            if (e.key === 'Home' || e.key === 'End') {
                if (searchFocused && hasSearchValue && !e.ctrlKey && !e.metaKey) {
                    return false;
                }
                e.preventDefault();
                e.stopPropagation();
                if (list.length > 0) {
                    state.paletteIndex = e.key === 'Home' ? 0 : list.length - 1;
                    renderPaletteView();
                }
                return true;
            }

            if (e.ctrlKey || e.metaKey) {
                return false;
            }

            if (
                e.key === 'ArrowDown' ||
                e.key === 'ArrowUp' ||
                e.key === 'PageDown' ||
                e.key === 'PageUp'
            ) {
                e.preventDefault();
                e.stopPropagation();
                if (!list.length) {
                    return true;
                }
                if (e.key === 'ArrowDown') {
                    state.paletteIndex = (state.paletteIndex + 1) % list.length;
                } else if (e.key === 'ArrowUp') {
                    state.paletteIndex = (state.paletteIndex - 1 + list.length) % list.length;
                } else {
                    const listEl = overlayEls?.paletteList;
                    const firstRow = listEl?.querySelector?.('.bt-palette-item');
                    const rowH =
                        firstRow?.offsetHeight ||
                        firstRow?.getBoundingClientRect?.().height ||
                        0;
                    const viewH = listEl?.clientHeight || 0;
                    const pageStep =
                        rowH > 0 && viewH > 0
                            ? Math.max(1, Math.floor(viewH / rowH) - 1)
                            : 6;
                    state.paletteIndex =
                        e.key === 'PageDown'
                            ? Math.min(list.length - 1, state.paletteIndex + pageStep)
                            : Math.max(0, state.paletteIndex - pageStep);
                }
                renderPaletteView();
                return true;
            }

            if (e.key === 'Enter' && list.length > 0) {
                const targetTag = String(e.target?.tagName || '').toUpperCase();
                if (searchFocused || (targetTag !== 'BUTTON' && targetTag !== 'A')) {
                    e.preventDefault();
                    e.stopPropagation();
                    const entry = list[state.paletteIndex];
                    if (entry) {
                        executePaletteEntry(entry, state.paletteIndex);
                    }
                    return true;
                }
            }
            return false;
        }

        function handleDocumentClick(e) {
            const path = typeof e?.composedPath === 'function' ? e.composedPath() : [];
            const inToolbar = toolbarHost && path.includes(toolbarHost);
            const inOverlay = overlayHost && path.includes(overlayHost);

            if (!inToolbar && state.openDropdownId) {
                closeToolbarDropdown();
                state.dockHoverExpanded = false;
                renderToolbarView();
            }
            if (!inOverlay && (state.openInfoId || state.recordingHotkey)) {
                state.openInfoId = null;
                state.openInfoTriggerEl = null;
                state.recordingHotkey = false;
                if (overlayHost) {
                    renderManagerView();
                    renderSettingsView();
                }
            }
        }

        function handleDocumentKeydown(e) {
            const path = typeof e?.composedPath === 'function' ? e.composedPath() : [];
            if (overlayHost && path.includes(overlayHost)) {
                return;
            }
            handleKeydown(e);
        }

        if (doc && typeof doc.addEventListener === 'function') {
            doc.addEventListener('click', handleDocumentClick);
            doc.addEventListener('keydown', handleDocumentKeydown);
        }

        function openConfirmModal({ title, message, actionLabel = 'Delete', onConfirm }) {
            ensureOverlayMounted();
            if (state.openInfoId !== null) {
                state.openInfoId = null;
                state.openInfoTriggerEl = null;
                if (state.managerOpen) {
                    renderManagerView();
                }
            }
            state.pendingConfirm = onConfirm;
            overlayEls.confirmTitle.textContent = title;
            overlayEls.confirmMessage.textContent = message;
            overlayEls.confirmAction.textContent = actionLabel;
            overlayEls.confirmBackdrop.classList.remove('hidden');
        }

        function closeConfirmModal() {
            state.pendingConfirm = null;
            if (overlayEls) {
                overlayEls.confirmBackdrop.classList.add('hidden');
            }
        }

        function setEditorReadOnlyMode(readOnly, packScript = null) {
            const isReadOnly = Boolean(readOnly);
            state.editorReadOnly = isReadOnly;
            state.editorReadOnlyScript = isReadOnly ? packScript : null;
            if (!overlayEls) {
                return;
            }
            overlayEls.edName.readOnly = isReadOnly;
            overlayEls.edLabel.readOnly = isReadOnly;
            overlayEls.edDesc.readOnly = isReadOnly;
            overlayEls.edMatch.readOnly = isReadOnly;
            overlayEls.edCode.readOnly = isReadOnly;
            overlayEls.edMatchBtns.classList.toggle('hidden', isReadOnly);
            overlayEls.edSave.classList.toggle('hidden', isReadOnly);
            overlayEls.edCopyCode.classList.toggle('hidden', !isReadOnly);
            overlayEls.edDuplicateLocal.classList.toggle('hidden', !isReadOnly);
            overlayEls.editorRoNote.classList.toggle('hidden', !isReadOnly);
            if (isReadOnly) {
                overlayEls.edDuplicateLocal.textContent = packScript?.removed
                    ? 'Convert to Local'
                    : 'Duplicate as Local';
                overlayEls.editorRoNote.textContent = packScript?.removed
                    ? 'Removed from bundled pack (read-only). Convert to Local to keep & edit.'
                    : 'Bundled pack script (read-only). Duplicate to customize.';
            }
        }

        function convertRemovedPackScript(s) {
            if (!s) {
                return;
            }
            const packId = s.packId;
            const packCache = state.packs[packId];
            const converted = Core.convertRemovedPackScriptToLocal(
                packCache,
                state.localScripts,
                state.layout,
                s.id
            );
            const nextPacks = { ...state.packs };
            if (packId && converted.packCache) {
                nextPacks[packId] = converted.packCache;
            }
            state.openInfoId = null;
            state.openInfoTriggerEl = null;
            emitStateChange({
                packs: nextPacks,
                localScripts: converted.localScripts,
                layout: converted.layout,
            });
            renderAll();
            showToast(`Converted "${s.name}" to Local Script`);
        }

        function openReadOnlyPackCodeModal(script) {
            if (!script) {
                return;
            }
            ensureOverlayMounted();
            state.openInfoId = null;
            state.openInfoTriggerEl = null;
            state.editingScriptId = null;
            state.editorOpen = true;
            setEditorReadOnlyMode(true, script);
            overlayEls.editorTitle.textContent = script.name;
            overlayEls.edName.value = script.name || '';
            overlayEls.edLabel.value = script.label || '';
            overlayEls.edDesc.value = script.description || '';
            overlayEls.edMatch.value = Array.isArray(script.match)
                ? script.match.join('\n')
                : '';
            overlayEls.edCode.value = script.code || '';
            overlayEls.editorError.classList.add('hidden');
            overlayEls.editorBackdrop.classList.remove('hidden');
            renderManagerView();
        }

        function duplicatePackScriptToEditor(script) {
            if (!script) {
                return;
            }
            ensureOverlayMounted();
            state.openInfoId = null;
            state.openInfoTriggerEl = null;
            state.editingScriptId = null;
            state.editorOpen = true;
            setEditorReadOnlyMode(false, null);
            overlayEls.editorTitle.textContent = 'Add Local Script';
            overlayEls.edName.value = `${script.name} (Copy)`;
            overlayEls.edLabel.value = script.label || '';
            overlayEls.edDesc.value = script.description || '';
            overlayEls.edMatch.value = Array.isArray(script.match)
                ? script.match.join('\n')
                : getCurrentOriginPattern(state.url);
            overlayEls.edCode.value = script.code || '';
            overlayEls.editorError.classList.add('hidden');
            overlayEls.editorBackdrop.classList.remove('hidden');
            renderManagerView();
        }

        function openEditorModal(scriptId = null) {
            ensureOverlayMounted();
            if (state.openInfoId !== null) {
                state.openInfoId = null;
                state.openInfoTriggerEl = null;
                if (state.managerOpen) {
                    renderManagerView();
                }
            }
            state.editingScriptId = scriptId;
            state.editorOpen = true;
            setEditorReadOnlyMode(false, null);
            const existing = scriptId ? state.localScripts[scriptId] : null;
            overlayEls.editorTitle.textContent = existing
                ? 'Edit Local Script'
                : 'Add Local Script';
            overlayEls.edName.value = existing?.name || '';
            overlayEls.edLabel.value = existing?.label || '';
            overlayEls.edDesc.value = existing?.description || '';
            overlayEls.edMatch.value = existing
                ? existing.match.join('\n')
                : getCurrentOriginPattern(state.url);
            overlayEls.edCode.value = existing?.code || '';
            overlayEls.editorError.classList.add('hidden');
            overlayEls.editorBackdrop.classList.remove('hidden');
        }

        function closeEditorModal() {
            state.editorOpen = false;
            state.editingScriptId = null;
            setEditorReadOnlyMode(false, null);
            if (overlayEls) {
                overlayEls.editorBackdrop.classList.add('hidden');
            }
        }

        function saveEditorForm() {
            if (state.editorReadOnly) {
                return;
            }
            const name = String(overlayEls.edName.value || '').trim();
            const label = String(overlayEls.edLabel?.value || '').trim();
            const description = String(overlayEls.edDesc.value || '').trim();
            const match = String(overlayEls.edMatch.value || '')
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean);
            const rawCode = String(overlayEls.edCode.value || '').trim();

            if (!name || !match.length || !rawCode) {
                overlayEls.editorError.textContent =
                    'Name, at least one @match pattern, and code are required.';
                overlayEls.editorError.classList.remove('hidden');
                return;
            }

            const invalidPattern = match.find((p) => !Core.isValidMatchPattern(p));
            if (invalidPattern) {
                overlayEls.editorError.textContent = `Invalid @match pattern: ${invalidPattern}`;
                overlayEls.editorError.classList.remove('hidden');
                return;
            }

            let id = state.editingScriptId;
            if (!id) {
                const baseId = `local:${Date.now()}`;
                id = baseId;
                let suffix = 1;
                while (id in state.localScripts) {
                    id = `${baseId}-${suffix}`;
                    suffix += 1;
                }
            }
            const existing = state.editingScriptId
                ? state.localScripts[state.editingScriptId]
                : null;
            const nextScriptEntry = {
                ...(existing || {}),
                id,
                source: 'local',
                name,
                description,
                match,
                code: rawCode,
            };
            if (label) {
                nextScriptEntry.label = label;
            } else {
                delete nextScriptEntry.label;
            }
            const nextLocalScripts = {
                ...state.localScripts,
                [id]: nextScriptEntry,
            };

            closeEditorModal();
            emitStateChange({ localScripts: nextLocalScripts });
            renderAll();
            showToast(`Saved "${name}"`);
        }

        function openExportModal() {
            ensureOverlayMounted();
            state.exportOpen = true;
            const envelope = Core.buildExportEnvelope(
                state.localScripts,
                state.layout,
                state.settings
            );
            overlayEls.exportPreview.value = JSON.stringify(envelope, null, 2);
            overlayEls.exportFeedback.textContent = '';
            overlayEls.exportBackdrop.classList.remove('hidden');
        }

        function closeExportModal() {
            state.exportOpen = false;
            if (overlayEls) {
                overlayEls.exportBackdrop.classList.add('hidden');
            }
        }

        async function copyExportJson() {
            if (!overlayEls) {
                return;
            }
            const box = overlayEls.exportPreview;
            const fb = overlayEls.exportFeedback;
            try {
                await navigator.clipboard.writeText(box.value);
                fb.textContent = 'Copied JSON to clipboard!';
            } catch {
                if (typeof box.focus === 'function') {
                    box.focus();
                }
                if (typeof box.select === 'function') {
                    box.select();
                }
                const ok =
                    doc &&
                    typeof doc.execCommand === 'function' &&
                    doc.execCommand('copy');
                fb.textContent = ok
                    ? 'Copied JSON to clipboard!'
                    : 'Clipboard unavailable — JSON selected, press Ctrl+C.';
            }
        }

        function downloadExportJson() {
            if (!overlayEls) {
                return;
            }
            const fb = overlayEls.exportFeedback;
            try {
                const blob = new Blob([overlayEls.exportPreview.value], {
                    type: 'application/json',
                });
                const url = URL.createObjectURL(blob);
                const a = doc.createElement('a');
                a.href = url;
                a.download = 'bookmarklet-toolbar-backup.json';
                (doc.body || doc.documentElement).appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                fb.textContent = 'Triggered download.';
            } catch {
                fb.textContent = 'Download unavailable in this environment — use Copy JSON.';
            }
        }

        function openImportModal() {
            ensureOverlayMounted();
            state.importOpen = true;
            overlayEls.importText.value = '';
            overlayEls.importError.classList.add('hidden');
            overlayEls.importBackdrop.classList.remove('hidden');
        }

        function closeImportModal() {
            state.importOpen = false;
            if (overlayEls) {
                overlayEls.importBackdrop.classList.add('hidden');
            }
        }

        function applyImportedJson(raw) {
            if (!overlayEls) {
                return;
            }
            try {
                const validated = Core.parseAndValidateImport(raw);
                closeImportModal();
                const partial = {
                    localScripts: validated.scripts,
                    layout: validated.layout,
                };
                if (validated.settings) {
                    partial.settings = validated.settings;
                }
                emitStateChange(partial);
                renderAll();
                showToast(
                    validated.settings
                        ? 'Imported & replaced Local Scripts, Layout, and Settings'
                        : 'Imported & replaced Local Scripts and Layout'
                );
            } catch (err) {
                overlayEls.importError.textContent = `Import error: ${err.message}`;
                overlayEls.importError.classList.remove('hidden');
            }
        }

        function getPaletteSubViewConfig(subKey) {
            if (subKey === 'dock-orientation') {
                return {
                    key: 'dock-orientation',
                    group: 'Dock Orientation',
                    placeholder: 'Select Dock Orientation…',
                    prefix: 'set-orientation:',
                    currentValue: getDockOrientationSetting(),
                    options: [
                        { value: 'auto', label: 'Auto', description: 'Vertical on portrait corners, horizontal elsewhere' },
                        { value: 'horizontal', label: 'Horizontal', description: 'Always use horizontal bar layout' },
                        { value: 'vertical', label: 'Vertical', description: 'Vertical column on corner snap zones' },
                    ],
                    onSelect(opt) {
                        setDockOrientation(opt.value);
                        showToast(`Dock orientation set to ${opt.label}`);
                    },
                };
            }
            if (subKey === 'dock-expand') {
                return {
                    key: 'dock-expand',
                    group: 'Dock Expand Mode',
                    placeholder: 'Select Dock Expand Mode…',
                    prefix: 'set-expand:',
                    currentValue: getDockExpandMode(),
                    options: [
                        { value: 'both', label: 'Hover + Click', description: 'Expand dock on hover (desktop) or click/tap' },
                        { value: 'click', label: 'Click', description: 'Expand dock only on click/tap' },
                    ],
                    onSelect(opt) {
                        setDockExpandMode(opt.value);
                        showToast(`Dock expand mode set to ${opt.label}`);
                    },
                };
            }
            if (subKey === 'dock-position') {
                return {
                    key: 'dock-position',
                    group: 'Dock Position',
                    placeholder: 'Select Dock Position…',
                    prefix: 'set-position:',
                    currentValue: getDockSnapZone(),
                    options: Core.DOCK_SNAP_ZONES.map((zone) => ({
                        value: zone,
                        label: DOCK_SNAP_LABELS[zone] || zone,
                        description: `Snap dock to ${DOCK_SNAP_LABELS[zone] || zone} (saves site & default position)`,
                    })),
                    onSelect(opt) {
                        setDockSnapZone(opt.value);
                        showToast(`Dock position set to ${opt.label}`);
                    },
                };
            }
            return null;
        }

        function exitPaletteSubView() {
            const saved = state.paletteReturnState;
            state.paletteSubView = null;
            state.paletteReturnState = null;
            if (saved) {
                state.paletteQuery = typeof saved.query === 'string' ? saved.query : '';
                state.paletteIndex = Number.isFinite(saved.index) ? saved.index : 0;
                pendingPaletteScrollTop = Number.isFinite(saved.scrollTop) ? saved.scrollTop : 0;
                if (overlayEls && overlayEls.paletteSearch) {
                    overlayEls.paletteSearch.value = state.paletteQuery;
                }
                renderPaletteView(saved);
            } else {
                state.paletteQuery = '';
                state.paletteIndex = 0;
                pendingPaletteScrollTop = 0;
                if (overlayEls && overlayEls.paletteSearch) {
                    overlayEls.paletteSearch.value = '';
                }
                renderPaletteView();
            }
            focusPaletteSearchIfDesktop();
        }

        function executePaletteEntry(entry, entryIndex) {
            if (!entry) {
                return;
            }
            if (state.openInfoId !== null) {
                state.openInfoId = null;
                state.openInfoTriggerEl = null;
            }
            if (Number.isFinite(entryIndex) && entryIndex >= 0) {
                state.paletteIndex = entryIndex;
            }
            if (entry.kind === 'script') {
                state.paletteSubView = null;
                state.paletteReturnState = null;
                pendingPaletteScrollTop = null;
                triggerRunScript(entry.script.id);
                return;
            }
            if (entry.id === 'sub-back') {
                exitPaletteSubView();
                return;
            }
            if (
                entry.id === 'sub-dock-orientation' ||
                entry.id === 'sub-dock-expand' ||
                entry.id === 'sub-dock-position'
            ) {
                state.paletteReturnState = {
                    entryId: entry.id,
                    index: Number.isFinite(entryIndex) ? entryIndex : state.paletteIndex,
                    query: state.paletteQuery,
                    scrollTop: (overlayEls && overlayEls.paletteList && overlayEls.paletteList.scrollTop) || 0,
                };
                state.paletteSubView = entry.id.slice(4);
                state.paletteQuery = '';
                state.paletteIndex = 0;
                pendingPaletteScrollTop = 0;
                if (overlayEls && overlayEls.paletteSearch) {
                    overlayEls.paletteSearch.value = '';
                }
                renderPaletteView();
                focusPaletteSearchIfDesktop();
                return;
            }
            if (entry.id === 'open-manager') {
                openManager();
                return;
            }
            if (entry.id === 'open-settings') {
                openSettings();
                return;
            }
            if (entry.id === 'new-local-script') {
                state.paletteOpen = false;
                state.paletteSubView = null;
                state.paletteReturnState = null;
                pendingPaletteScrollTop = null;
                openEditorModal(null);
                renderPaletteView();
                return;
            }
            if (entry.id === 'open-export') {
                state.paletteOpen = false;
                state.paletteSubView = null;
                state.paletteReturnState = null;
                pendingPaletteScrollTop = null;
                openExportModal();
                renderPaletteView();
                return;
            }
            if (entry.id === 'open-import') {
                state.paletteOpen = false;
                state.paletteSubView = null;
                state.paletteReturnState = null;
                pendingPaletteScrollTop = null;
                openImportModal();
                renderPaletteView();
                return;
            }
            if (entry.id === 'record-hotkey') {
                openSettings();
                state.recordingHotkey = true;
                renderSettingsView();
                return;
            }
            if (entry.id === 'toggle-dock-site') {
                state.paletteOpen = true;
                toggleDockOnCurrentSite();
                focusPaletteSearchIfDesktop();
                return;
            }
            if (entry.id === 'toggle-default-visible') {
                const nextVal = !(state.settings?.dockDefaultVisible !== false);
                state.paletteOpen = true;
                setDockDefaultVisible(nextVal);
                showToast(`Default dock visibility set to ${nextVal ? 'Shown' : 'Hidden'}`);
                focusPaletteSearchIfDesktop();
                return;
            }
            if (entry.id === 'toggle-folder-hover') {
                const nextVal = !(state.settings?.folderHoverOpen === true);
                state.paletteOpen = true;
                setBooleanSetting('folderHoverOpen', nextVal);
                showToast(`Open folders & More on hover: ${nextVal ? 'On' : 'Off'}`);
                focusPaletteSearchIfDesktop();
                return;
            }
            if (entry.id === 'toggle-keep-folder-open') {
                const nextVal = !(state.settings?.keepFolderOpenAfterRun === true);
                state.paletteOpen = true;
                setBooleanSetting('keepFolderOpenAfterRun', nextVal);
                showToast(`Keep folder & More open after run: ${nextVal ? 'On' : 'Off'}`);
                focusPaletteSearchIfDesktop();
                return;
            }
            if (typeof entry.onApplyOption === 'function') {
                state.paletteOpen = true;
                entry.onApplyOption();
                renderPaletteView();
                focusPaletteSearchIfDesktop();
            }
        }

        function selectPaletteChip(chipScope) {
            const rawTerm = Core.stripSearchPrefix(state.paletteQuery, 'palette');
            const nextQuery =
                chipScope === 'all'
                    ? rawTerm
                    : rawTerm
                        ? `${chipScope}: ${rawTerm}`
                        : `${chipScope}:`;
            state.paletteQuery = nextQuery;
            state.paletteIndex = 0;
            if (overlayEls && overlayEls.paletteSearch) {
                overlayEls.paletteSearch.value = nextQuery;
            }
            renderPaletteView();
            focusPaletteSearchIfDesktop();
        }

        function renderPaletteView(restoreSnapshot = null) {
            if (!overlayEls) {
                return;
            }
            if (!state.paletteOpen) {
                state.paletteQuery = '';
                if (overlayEls.paletteSearch && overlayEls.paletteSearch.value) {
                    overlayEls.paletteSearch.value = '';
                }
            }
            overlayEls.paletteBackdrop.classList.toggle('hidden', !state.paletteOpen);
            const scriptsMap = getScriptsMap();
            const hasRemoved = Core.hasRemovedPlacedScript(state.layout, scriptsMap);
            overlayEls.paletteRemovedDot.classList.toggle('hidden', !hasRemoved);

            if (!state.paletteOpen) {
                overlayEls.paletteSearchHelpPopover?.classList.add('hidden');
                overlayEls.paletteSearchHelpBtn?.classList.remove('bt-help-btn-active');
                return;
            }

            const activeSub = state.paletteSubView
                ? getPaletteSubViewConfig(state.paletteSubView)
                : null;
            if (overlayEls.paletteSearch) {
                overlayEls.paletteSearch.placeholder = activeSub
                    ? activeSub.placeholder
                    : 'Search scripts, commands, or settings…';
            }
            if (overlayEls.paletteChips) {
                overlayEls.paletteChips.classList.toggle('hidden', !!activeSub);
            }
            if (overlayEls.paletteSearchHelpBtn) {
                overlayEls.paletteSearchHelpBtn.classList.toggle('hidden', !!activeSub);
                overlayEls.paletteSearchHelpBtn.classList.toggle(
                    'bt-help-btn-active',
                    !activeSub && state.openInfoId === 'palette-search-help'
                );
            }
            const palHelpOpen = !activeSub && state.openInfoId === 'palette-search-help';
            if (overlayEls.paletteSearchHelpPopover) {
                overlayEls.paletteSearchHelpPopover.classList.toggle('hidden', !palHelpOpen);
                if (palHelpOpen) {
                    renderSearchHelpPopover(
                        overlayEls.paletteSearchHelpPopover,
                        'palette',
                        (example) => {
                            state.paletteQuery = example;
                            state.paletteIndex = 0;
                            state.openInfoId = null;
                            state.openInfoTriggerEl = null;
                            if (overlayEls.paletteSearch) {
                                overlayEls.paletteSearch.value = example;
                            }
                            renderPaletteView();
                            focusPaletteSearchIfDesktop();
                        }
                    );
                    if (overlayEls.paletteSearchHelpBtn) {
                        positionPopoverInViewport(
                            overlayEls.paletteSearchHelpPopover,
                            overlayEls.paletteSearchHelpBtn,
                            win,
                            doc,
                            { align: 'right' }
                        );
                    }
                }
            }
            if (overlayEls.paletteHint) {
                overlayEls.paletteHint.textContent = activeSub
                    ? '↑/↓ navigate • Enter select • Esc back'
                    : '↑/↓ navigate • Enter run';
            }

            let items = [];
            let parsed = { scope: 'all', term: '', chipScope: 'all' };
            if (activeSub) {
                const subQuery = state.paletteQuery.trim().toLowerCase();
                items.push({
                    kind: 'command',
                    group: activeSub.group,
                    id: 'sub-back',
                    name: 'Back',
                    description: 'Return to Command Palette',
                    badge: null,
                    noIcon: true,
                });
                activeSub.options.forEach((opt) => {
                    const isActiveOpt = opt.value === activeSub.currentValue;
                    const haystack = `${opt.label} ${opt.value} ${opt.description}`.toLowerCase();
                    if (!subQuery || haystack.includes(subQuery)) {
                        items.push({
                            kind: 'command',
                            group: activeSub.group,
                            id: `${activeSub.prefix}${opt.value}`,
                            name: opt.label,
                            description: opt.description,
                            badge: isActiveOpt ? 'Active' : null,
                            noIcon: true,
                            onApplyOption: () => activeSub.onSelect(opt),
                        });
                    }
                });
            } else {
                parsed = Core.parseSearchQuery(state.paletteQuery, 'palette');
                const q = parsed.term;
                if (overlayEls.paletteChips) {
                    overlayEls.paletteChips
                        .querySelectorAll('.bt-palette-chip')
                        .forEach((btn) => {
                            btn.classList.toggle(
                                'bt-palette-chip-active',
                                btn.dataset.chipScope === parsed.chipScope
                            );
                        });
                }

                const includeScripts =
                    parsed.scope === 'all' || parsed.chipScope === 'scripts';
                const includeCommands =
                    parsed.scope === 'all' || parsed.scope === 'commands';
                const includeSettings =
                    parsed.scope === 'all' || parsed.scope === 'settings';

                if (includeScripts) {
                    const matching = Object.values(scriptsMap).filter(
                        (s) =>
                            Core.scriptMatchesUrl(s, state.url) &&
                            Core.matchesScriptSearch(s, parsed, {
                                packs: state.packs,
                                layout: state.layout,
                            })
                    );

                    const recentIds = Object.entries(state.recents || {})
                        .sort((a, b) => (b[1]?.lastRunAt || 0) - (a[1]?.lastRunAt || 0))
                        .map(([id]) => id);
                    const recentScripts = recentIds
                        .map((id) => matching.find((s) => s.id === id))
                        .filter(Boolean);
                    const otherScripts =
                        parsed.scope === 'recent'
                            ? []
                            : matching.filter((s) => !recentIds.includes(s.id));

                    items.push(
                        ...recentScripts.map((s) => ({
                            kind: 'script',
                            group: 'Recently Run',
                            script: s,
                        })),
                        ...otherScripts.map((s) => ({
                            kind: 'script',
                            group: 'Scripts',
                            script: s,
                        }))
                    );
                }

                if (includeCommands) {
                    const commandEntries = [
                        {
                            id: 'open-manager',
                            name: 'Open Manager',
                            description: 'Organize Toolbar layout, Folders, and Library scripts',
                            keywords: 'manager toolbar folders library layout',
                        },
                        {
                            id: 'open-settings',
                            name: 'Open Settings',
                            description: 'Configure Dock, Shortcut, Folder behavior, and Backup',
                            keywords: 'settings preferences configure dock hotkey',
                        },
                        {
                            id: 'new-local-script',
                            name: 'New Local Script',
                            description: 'Create a custom local bookmarklet script',
                            keywords: 'add new create local script',
                        },
                        {
                            id: 'open-export',
                            name: 'Export Configuration',
                            description: 'Export Local Scripts and Toolbar Layout to JSON',
                            keywords: 'export backup json',
                        },
                        {
                            id: 'open-import',
                            name: 'Import Configuration',
                            description: 'Import Local Scripts and Toolbar Layout from JSON',
                            keywords: 'import restore json',
                        },
                    ];

                    commandEntries.forEach((cmd) => {
                        const haystack = `${cmd.name} ${cmd.description} ${cmd.keywords} command action`.toLowerCase();
                        if (!q || haystack.includes(q)) {
                            items.push({
                                kind: 'command',
                                group: 'Commands',
                                badge: null,
                                ...cmd,
                            });
                        }
                    });
                }

                if (includeSettings) {
                    const settingEntries = [
                        {
                            id: 'record-hotkey',
                            name: 'Change Command Palette Shortcut',
                            description: `Current shortcut: ${state.settings.hotkey}`,
                            keywords: 'hotkey shortcut keybinding key',
                            badge: state.settings.hotkey,
                        },
                    ];

                    const currentOrigin = getCurrentOrigin();
                    if (currentOrigin) {
                        const dockHidden = !Core.isDockVisibleOnOrigin(state.settings, currentOrigin);
                        settingEntries.push({
                            id: 'toggle-dock-site',
                            name: dockHidden
                                ? 'Show Dock on Current Site'
                                : 'Hide Dock on Current Site',
                            description: `${dockHidden ? 'Show' : 'Hide'} the floating Bookmarklet Toolbar dock on ${currentOrigin}`,
                            keywords: 'hide show dock current site toggle visibility',
                            badge: dockHidden ? 'Hidden' : 'Shown',
                        });
                    }

                    const defaultVisLabel =
                        state.settings?.dockDefaultVisible !== false ? 'Shown' : 'Hidden';
                    const folderHoverLabel = state.settings?.folderHoverOpen ? 'On' : 'Off';
                    const keepFolderLabel = state.settings?.keepFolderOpenAfterRun ? 'On' : 'Off';
                    const orientCfg = getPaletteSubViewConfig('dock-orientation');
                    const orientActive = orientCfg.options.find(
                        (o) => o.value === orientCfg.currentValue
                    );
                    const expandCfg = getPaletteSubViewConfig('dock-expand');
                    const expandActive = expandCfg.options.find(
                        (o) => o.value === expandCfg.currentValue
                    );
                    const posCfg = getPaletteSubViewConfig('dock-position');
                    const posActive = posCfg.options.find(
                        (o) => o.value === posCfg.currentValue
                    );

                    settingEntries.push(
                        {
                            id: 'toggle-default-visible',
                            name: 'Default Dock Visibility',
                            description: `Currently ${defaultVisLabel} by default on matched sites (click to toggle)`,
                            keywords: 'default dock visibility shown hidden',
                            badge: defaultVisLabel,
                        },
                        {
                            id: 'toggle-folder-hover',
                            name: 'Open Folders & More on Hover',
                            description: 'Toggle opening toolbar folders and More » on hover',
                            keywords: 'folder hover more overflow open',
                            badge: folderHoverLabel,
                        },
                        {
                            id: 'toggle-keep-folder-open',
                            name: 'Keep Folder & More Open After Run',
                            description: 'Toggle keeping folders and More » open after running a script',
                            keywords: 'keep folder open run chain more',
                            badge: keepFolderLabel,
                        },
                        {
                            id: 'sub-dock-orientation',
                            name: 'Dock Orientation',
                            description: 'Choose Auto, Horizontal, or Vertical corner dock layout',
                            keywords: 'orientation auto horizontal vertical',
                            badge: orientActive ? orientActive.label : 'Auto',
                        },
                        {
                            id: 'sub-dock-expand',
                            name: 'Dock Expand Mode',
                            description: 'Choose Hover + Click or Click dock expansion',
                            keywords: 'dock expand mode hover click both',
                            badge: expandActive ? expandActive.label : 'Hover + Click',
                        },
                        {
                            id: 'sub-dock-position',
                            name: 'Dock Position',
                            description: 'Move dock to Top/Bottom Left, Center, or Right (saved per site & default)',
                            keywords: 'dock position snap zone move corner',
                            badge: posActive ? posActive.label : 'Bottom Center',
                        }
                    );

                    settingEntries.forEach((cmd) => {
                        const haystack = `${cmd.name} ${cmd.description} ${cmd.keywords} setting settings ${cmd.badge || ''}`.toLowerCase();
                        if (!q || haystack.includes(q)) {
                            items.push({
                                kind: 'command',
                                group: 'Settings',
                                ...cmd,
                            });
                        }
                    });

                    // Direct-search setting options under Settings (when settings: scoped or query is non-empty)
                    if (parsed.scope === 'settings' || q) {
                        for (const subCfg of [orientCfg, expandCfg, posCfg]) {
                            for (const opt of subCfg.options) {
                                const directTitle = `${subCfg.group}: ${opt.label}`;
                                const haystack = `${directTitle} ${opt.value} ${opt.description} setting settings`.toLowerCase();
                                if (!q || haystack.includes(q)) {
                                    items.push({
                                        kind: 'command',
                                        group: 'Settings',
                                        id: `${subCfg.prefix}${opt.value}`,
                                        name: directTitle,
                                        description: opt.description,
                                        badge: opt.value === subCfg.currentValue ? 'Active' : null,
                                        onApplyOption: () => subCfg.onSelect(opt),
                                    });
                                }
                            }
                        }
                    }
                }
            }

            state.paletteItems = items;
            if (restoreSnapshot) {
                const matchIndex = restoreSnapshot.entryId
                    ? items.findIndex((item) => item.id === restoreSnapshot.entryId)
                    : -1;
                if (matchIndex >= 0) {
                    state.paletteIndex = matchIndex;
                } else {
                    const fallbackIdx = Number.isFinite(restoreSnapshot.index)
                        ? restoreSnapshot.index
                        : 0;
                    state.paletteIndex = items.length
                        ? Math.max(0, Math.min(fallbackIdx, items.length - 1))
                        : 0;
                }
            } else if (state.paletteIndex >= items.length) {
                state.paletteIndex = Math.max(0, items.length - 1);
            }

            const list = overlayEls.paletteList;
            const prevPaletteScroll = list.scrollTop || 0;
            clearNode(list);
            if (!items.length) {
                pendingPaletteScrollTop = null;
                const empty = doc.createElement('div');
                empty.className = 'bt-subtitle';
                empty.style.padding = '16px';
                empty.style.textAlign = 'center';
                empty.textContent = activeSub
                    ? 'No matching options.'
                    : parsed.scope === 'settings'
                        ? 'No matching settings.'
                        : parsed.scope === 'commands'
                            ? 'No matching commands.'
                            : `No matching scripts for ${getSiteBrand(state.url)}.`;
                list.appendChild(empty);
                return;
            }

            let currentGroup = '';
            let activeRowEl = null;
            items.forEach((entry, i) => {
                if (entry.group !== currentGroup) {
                    currentGroup = entry.group;
                    const h = doc.createElement('div');
                    h.className = 'bt-palette-group';
                    h.textContent = currentGroup;
                    list.appendChild(h);
                }

                const active = i === state.paletteIndex;
                const row = doc.createElement('button');
                row.type = 'button';
                row.className = `bt-palette-item ${active ? 'bt-palette-item-active' : ''}`.trim();
                if (active) {
                    activeRowEl = row;
                }

                const topLine = doc.createElement('div');
                topLine.className = 'bt-row-nowrap';

                const titleSpan = doc.createElement('span');
                titleSpan.className = 'bt-palette-item-title';

                let titleText = '';
                let badgeSpan = null;
                let badgeText = '';
                let descText = '';
                if (entry.kind === 'script') {
                    const s = entry.script;
                    const packMeta = s.packId ? state.packs[s.packId] : null;
                    badgeText =
                        s.source === 'local'
                            ? 'Local'
                            : packMeta?.name || s.packId || 'Pack';
                    titleText = s.name || '';
                    titleSpan.textContent = titleText;
                    badgeSpan = doc.createElement('span');
                    badgeSpan.className = 'bt-badge';
                    badgeSpan.textContent = badgeText;
                    descText = s.description ? String(s.description) : '';
                    row.dataset.scriptId = s.id;
                    row.addEventListener('click', () => executePaletteEntry(entry, i));
                } else {
                    titleText = entry.name || '';
                    if (entry.id === 'sub-back') {
                        row.classList.add('bt-palette-back-row');
                        titleSpan.classList.add('bt-inline-icon-wrap');
                        setIconLabel(titleSpan, doc, 'arrow-left', titleText, { size: 13 });
                    } else if (entry.noIcon) {
                        titleSpan.textContent = titleText;
                    } else {
                        row.classList.add('bt-gear-btn');
                        titleSpan.classList.add('bt-inline-icon-wrap');
                        setIconLabel(titleSpan, doc, 'settings', titleText, { size: 13 });
                    }
                    if (entry.badge !== null) {
                        badgeText = entry.badge || 'Command';
                        badgeSpan = doc.createElement('span');
                        badgeSpan.className = 'bt-badge';
                        badgeSpan.textContent = badgeText;
                    }
                    descText = entry.description ? String(entry.description) : '';
                    row.dataset.commandId = entry.id;
                    row.addEventListener('click', () => executePaletteEntry(entry, i));
                }

                if (badgeSpan) {
                    topLine.append(titleSpan, badgeSpan);
                } else {
                    topLine.append(titleSpan);
                }
                row.appendChild(topLine);
                let descLine = null;
                if (descText) {
                    descLine = doc.createElement('div');
                    descLine.className = 'bt-subtitle';
                    if (active) {
                        descLine.style.color = 'inherit';
                        descLine.style.opacity = '0.88';
                    }
                    descLine.textContent = descText;
                    row.appendChild(descLine);
                }

                const syncTruncatedTitle = (el, text) => {
                    if (!el) return;
                    const clientW = Number(el.clientWidth) || 0;
                    const scrollW = Number(el.scrollWidth) || 0;
                    const isTruncated = clientW > 0 && scrollW > clientW + 1;
                    if (isTruncated && text) {
                        el.title = text;
                    } else if (el.title) {
                        el.title = '';
                        if (typeof el.removeAttribute === 'function') {
                            el.removeAttribute('title');
                        }
                    }
                };
                const syncRowTooltips = () => {
                    syncTruncatedTitle(titleSpan, titleText);
                    syncTruncatedTitle(descLine, descText);
                    syncTruncatedTitle(badgeSpan, badgeText);
                };
                row.addEventListener('mouseenter', syncRowTooltips);
                row.addEventListener('focusin', syncRowTooltips);
                list.appendChild(row);
            });

            if (pendingPaletteScrollTop !== null) {
                list.scrollTop = pendingPaletteScrollTop;
                pendingPaletteScrollTop = null;
            } else {
                list.scrollTop = state.paletteIndex === 0 ? 0 : prevPaletteScroll;
            }
            if (activeRowEl && typeof activeRowEl.scrollIntoView === 'function') {
                activeRowEl.scrollIntoView({ block: 'nearest' });
            }
        }

        function renderSettingsView() {
            if (!overlayEls || !overlayEls.settingsBackdrop) {
                return;
            }
            overlayEls.settingsBackdrop.classList.toggle('hidden', !state.settingsOpen);
            if (!state.settingsOpen) {
                return;
            }

            overlayEls.btnHotkeyRecord.textContent = state.recordingHotkey
                ? 'Press shortcut…'
                : `Shortcut: ${state.settings.hotkey}`;
            overlayEls.btnHotkeyRecord.classList.toggle(
                'bt-action-btn-recording',
                state.recordingHotkey
            );

            const expandMode = getDockExpandMode();
            Object.entries(overlayEls.dockModeButtons || {}).forEach(([modeId, modeBtn]) => {
                const isActive = modeId === expandMode;
                modeBtn.classList.toggle('bt-segmented-btn-active', isActive);
                modeBtn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
            });

            const dockOrientation = getDockOrientationSetting();
            Object.entries(overlayEls.dockOrientationButtons || {}).forEach(
                ([orientationId, orientationBtn]) => {
                    const isActive = orientationId === dockOrientation;
                    orientationBtn.classList.toggle('bt-segmented-btn-active', isActive);
                    orientationBtn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
                }
            );

            const defaultVisible = state.settings?.dockDefaultVisible !== false ? 'true' : 'false';
            Object.entries(overlayEls.dockDefaultVisibleButtons || {}).forEach(
                ([visId, visBtn]) => {
                    const isActive = visId === defaultVisible;
                    visBtn.classList.toggle('bt-segmented-btn-active', isActive);
                    visBtn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
                }
            );

            const mgrOrigin = getCurrentOrigin();
            const isDockVisibleHere = mgrOrigin
                ? Core.isDockVisibleOnOrigin(state.settings, mgrOrigin)
                : false;
            const isDockHiddenHere = mgrOrigin ? !isDockVisibleHere : false;
            if (overlayEls.settingsSiteStatus) {
                if (!mgrOrigin) {
                    overlayEls.settingsSiteStatus.textContent =
                        'Per-site visibility requires an HTTP(S) origin.';
                } else if (state.settings?.dockSiteVisibility?.[mgrOrigin]) {
                    overlayEls.settingsSiteStatus.textContent = `Override active on ${mgrOrigin}`;
                } else {
                    overlayEls.settingsSiteStatus.textContent = `Following default on ${mgrOrigin}`;
                }
            }
            if (overlayEls.btnToggleDockSite) {
                overlayEls.btnToggleDockSite.disabled = !mgrOrigin;
                overlayEls.btnToggleDockSite.textContent = isDockHiddenHere
                    ? 'Show dock on this site'
                    : 'Hide dock on this site';
                overlayEls.btnToggleDockSite.setAttribute(
                    'aria-pressed',
                    isDockHiddenHere ? 'true' : 'false'
                );
            }

            if (overlayEls.chkFolderHoverOpen) {
                overlayEls.chkFolderHoverOpen.checked = state.settings?.folderHoverOpen === true;
            }
            if (overlayEls.chkKeepFolderOpen) {
                overlayEls.chkKeepFolderOpen.checked =
                    state.settings?.keepFolderOpenAfterRun === true;
            }
        }

        function renderManagerView() {
            if (!overlayEls) {
                return;
            }
            overlayEls.managerBackdrop.classList.toggle('hidden', !state.managerOpen);
            activeTooltipSyncs.clear();
            if (!state.managerOpen) {
                return;
            }
            const prevScrollTop = overlayEls.managerBody
                ? overlayEls.managerBody.scrollTop || 0
                : 0;
            const prevLibScrollTop = overlayEls.librarySection
                ? overlayEls.librarySection.scrollTop || 0
                : 0;

            const scriptsMap = getScriptsMap();
            const strip = overlayEls.toolbarStrip;
            clearNode(strip);
            const dndCtx = { root: overlayShadow, dragState: state.dragState };

            bindDropTarget(
                strip,
                'toolbar-end',
                (payload) => {
                    if (payload.kind === 'toolbar-folder') {
                        return {
                            style: 'drop-active-zone',
                            hint: 'Move folder to end of Toolbar',
                            accept: () => {
                                const nextLayout = Core.moveToolbarNode(
                                    state.layout,
                                    payload.index,
                                    state.layout.length
                                );
                                emitStateChange({ layout: nextLayout });
                                renderAll();
                            },
                        };
                    }
                    if (payload.scriptId) {
                        return {
                            style: 'drop-active-zone',
                            hint: 'Place script on Toolbar',
                            accept: () => {
                                const nextLayout = Core.placeScriptOnToolbarAt(
                                    state.layout,
                                    payload.scriptId,
                                    state.layout.length
                                );
                                emitStateChange({ layout: nextLayout });
                                renderAll();
                            },
                        };
                    }
                    return null;
                },
                dndCtx
            );

            if (overlayEls.toolbarOnlySite) {
                overlayEls.toolbarOnlySite.setAttribute(
                    'aria-pressed',
                    state.toolbarOnlySite ? 'true' : 'false'
                );
                overlayEls.toolbarOnlySite.classList.toggle(
                    'bt-site-toggle-active',
                    state.toolbarOnlySite
                );
                setIconLabel(
                    overlayEls.toolbarOnlySite,
                    doc,
                    state.toolbarOnlySite ? 'check' : 'globe',
                    'Matches this page',
                    { size: 12 }
                );
            }

            let hiddenToolbarCount = 0;
            state.layout.forEach((node, idx) => {
                if (node.type === 'script') {
                    const s = scriptsMap[node.scriptId];
                    const isMatchingNode = Core.doesLayoutNodeMatchUrl(
                        node,
                        scriptsMap,
                        state.url
                    );
                    if (
                        state.toolbarOnlySite &&
                        !isMatchingNode &&
                        state.editingLabelIndex !== idx
                    ) {
                        hiddenToolbarCount += 1;
                        return;
                    }
                    if (state.editingLabelIndex === idx) {
                        strip.appendChild(
                            createInlineEditPill({
                                doc,
                                initialValue: node.label || s?.label || s?.name || '',
                                placeholder: 'Button label…',
                                onCommit: (val) => {
                                    const defaultLabel = s?.label || s?.name || '';
                                    const customLabel =
                                        val && val !== defaultLabel ? val : '';
                                    const nextLayout = Core.setScriptLabel(
                                        state.layout,
                                        { kind: 'toolbar', index: idx },
                                        customLabel
                                    );
                                    state.editingLabelIndex = null;
                                    emitStateChange({ layout: nextLayout });
                                    renderAll();
                                },
                                onCancel: () => {
                                    state.editingLabelIndex = null;
                                    renderManagerView();
                                },
                            })
                        );
                    } else {
                        const btnLabel = node.label || s?.label || s?.name || node.scriptId;
                        const isMatchingNode = Core.doesLayoutNodeMatchUrl(
                            node,
                            scriptsMap,
                            state.url
                        );
                        const pill = doc.createElement('div');
                        pill.className = `pill-base bt-pill-draggable ${s?.removed ? 'bt-pill-removed' : ''} ${isMatchingNode ? '' : 'bt-pill-dimmed'}`.trim();
                        pill.style.cursor = 'grab';
                        pill.dataset.toolbarScript = node.scriptId;
                        const pillPayload = {
                            kind: 'toolbar-script',
                            index: idx,
                            scriptId: node.scriptId,
                        };
                        attachDraggable(pill, pillPayload, overlayShadow, state.dragState);
                        attachTouchPointerDrag({
                            triggerEl: pill,
                            sourceEl: pill,
                            payload: pillPayload,
                            label: btnLabel,
                            root: overlayShadow,
                            doc,
                            dragState: state.dragState,
                        });

                        bindDropTarget(
                            pill,
                            `toolbar:${idx}`,
                            (payload, e) => {
                                if (
                                    payload.kind === 'toolbar-script' &&
                                    payload.index === idx
                                ) {
                                    return null;
                                }
                                const side = getHalfSide(pill, e);
                                const targetIdx = side === 'before' ? idx : idx + 1;
                                const verb = side === 'before' ? 'before' : 'after';
                                if (payload.kind === 'toolbar-folder') {
                                    return {
                                        style:
                                            side === 'before'
                                                ? 'drop-active-before'
                                                : 'drop-active-after',
                                        hint: `Move folder ${verb} "${btnLabel}"`,
                                        accept: () => {
                                            const nextLayout = Core.moveToolbarNode(
                                                state.layout,
                                                payload.index,
                                                targetIdx
                                            );
                                            emitStateChange({ layout: nextLayout });
                                            renderAll();
                                        },
                                    };
                                }
                                if (payload.scriptId) {
                                    return {
                                        style:
                                            side === 'before'
                                                ? 'drop-active-before'
                                                : 'drop-active-after',
                                        hint: `Place ${verb} "${btnLabel}" on Toolbar`,
                                        accept: () => {
                                            const nextLayout = Core.placeScriptOnToolbarAt(
                                                state.layout,
                                                payload.scriptId,
                                                targetIdx
                                            );
                                            emitStateChange({ layout: nextLayout });
                                            renderAll();
                                        },
                                    };
                                }
                                return null;
                            },
                            dndCtx
                        );

                        const label = doc.createElement('span');
                        label.style.fontWeight = '500';
                        if (s?.removed) {
                            label.className = 'bt-inline-icon-wrap';
                            label.append(btnLabel, createIconSvg(doc, 'warning', { size: 13 }));
                        } else {
                            label.textContent = btnLabel;
                        }
                        label.title = 'Double-click to customize toolbar label';
                        label.addEventListener('dblclick', (e) => {
                            e.stopPropagation();
                            state.editingLabelIndex = idx;
                            renderManagerView();
                        });
                        pill.appendChild(label);

                        const renameBtn = doc.createElement('button');
                        renameBtn.type = 'button';
                        renameBtn.className = 'bt-status-slot bt-inline-rename-btn';
                        renameBtn.dataset.action = 'rename-toolbar-item';
                        renameBtn.title = 'Rename toolbar button';
                        renameBtn.setAttribute('aria-label', 'Rename toolbar button');
                        renameBtn.appendChild(createIconSvg(doc, 'edit', { size: 12 }));
                        renameBtn.addEventListener('click', (e) => {
                            e.stopPropagation();
                            state.editingLabelIndex = idx;
                            renderManagerView();
                        });
                        pill.appendChild(renameBtn);

                        strip.appendChild(pill);
                    }
                } else if (node.type === 'folder') {
                    const selected = state.selectedFolderId === node.id;
                    const folderMatchesSite = Core.doesLayoutNodeMatchUrl(
                        node,
                        scriptsMap,
                        state.url
                    );
                    if (state.toolbarOnlySite && !folderMatchesSite && !selected) {
                        hiddenToolbarCount += 1;
                        return;
                    }
                    const fPill = doc.createElement('div');
                    fPill.className = `pill-base bt-pill-draggable ${selected ? 'bt-pill-selected' : ''} ${folderMatchesSite ? '' : 'bt-pill-dimmed'}`.trim();
                    fPill.style.cursor = 'pointer';
                    fPill.dataset.folderPill = node.id;
                    const folderPayload = {
                        kind: 'toolbar-folder',
                        index: idx,
                        folderId: node.id,
                    };
                    attachDraggable(fPill, folderPayload, overlayShadow, state.dragState);
                    attachTouchPointerDrag({
                        triggerEl: fPill,
                        sourceEl: fPill,
                        payload: folderPayload,
                        label: `📁 ${node.name}`,
                        root: overlayShadow,
                        doc,
                        dragState: state.dragState,
                        onSuppressClick: () => {
                            suppressNextFolderPillClick = true;
                            setTimeout(() => {
                                suppressNextFolderPillClick = false;
                            }, 0);
                        },
                    });

                    bindDropTarget(
                        fPill,
                        `pill-folder:${node.id}`,
                        (payload, e) => {
                            if (payload.kind === 'toolbar-folder') {
                                if (payload.index === idx) {
                                    return null;
                                }
                                const side = getHalfSide(fPill, e);
                                const targetIdx = side === 'before' ? idx : idx + 1;
                                return {
                                    style:
                                        side === 'before'
                                            ? 'drop-active-before'
                                            : 'drop-active-after',
                                    hint: `Move folder ${side === 'before' ? 'before' : 'after'} "${node.name}"`,
                                    accept: () => {
                                        const nextLayout = Core.moveToolbarNode(
                                            state.layout,
                                            payload.index,
                                            targetIdx
                                        );
                                        emitStateChange({ layout: nextLayout });
                                        renderAll();
                                    },
                                };
                            }
                            if (
                                payload.kind === 'folder-item' &&
                                payload.folderId === node.id
                            ) {
                                return null;
                            }
                            if (payload.scriptId) {
                                return {
                                    style: 'drop-active-folder',
                                    hint: `Drop script into folder "${node.name}"`,
                                    accept: () => {
                                        const nextLayout = Core.moveScriptToFolder(
                                            state.layout,
                                            payload.scriptId,
                                            node.id
                                        );
                                        state.selectedFolderId = node.id;
                                        emitStateChange({ layout: nextLayout });
                                        renderAll();
                                    },
                                };
                            }
                            return null;
                        },
                        dndCtx
                    );

                    const fNameSpan = doc.createElement('span');
                    fNameSpan.className = 'bt-inline-icon-wrap';
                    fNameSpan.style.fontWeight = '500';
                    fNameSpan.style.pointerEvents = 'none';
                    setIconLabel(fNameSpan, doc, 'folder', node.name, { size: 13 });
                    const fCountSpan = doc.createElement('span');
                    fCountSpan.style.opacity = '0.75';
                    fCountSpan.style.pointerEvents = 'none';
                    fCountSpan.textContent = `(${node.items.length})`;
                    const fChev = createIconSvg(doc, 'chevron-down', {
                        size: 12,
                        className: 'bt-folder-chev',
                    });
                    fChev.style.pointerEvents = 'none';
                    fPill.append(fNameSpan, fCountSpan, fChev);

                    fPill.addEventListener('click', () => {
                        if (suppressNextFolderPillClick) {
                            suppressNextFolderPillClick = false;
                            return;
                        }
                        state.selectedFolderId = selected ? null : node.id;
                        renderManagerView();
                    });
                    strip.appendChild(fPill);
                }
            });

            if (state.addingFolderInline) {
                strip.appendChild(
                    createInlineEditPill({
                        doc,
                        initialValue: '',
                        placeholder: 'Folder name…',
                        onCommit: (name) => {
                            state.addingFolderInline = false;
                            if (name) {
                                const created = Core.createFolder(state.layout, name);
                                if (created.folder) {
                                    state.selectedFolderId = created.folder.id;
                                }
                                emitStateChange({ layout: created.layout });
                                renderAll();
                            } else {
                                renderManagerView();
                            }
                        },
                        onCancel: () => {
                            state.addingFolderInline = false;
                            renderManagerView();
                        },
                    })
                );
            } else {
                const addPill = doc.createElement('button');
                addPill.type = 'button';
                addPill.className = 'pill-base bt-add-folder-pill bt-inline-icon-wrap';
                addPill.dataset.action = 'add-folder';
                setIconLabel(addPill, doc, 'plus', 'Folder', { size: 12 });
                addPill.addEventListener('click', (e) => {
                    e.stopPropagation();
                    state.addingFolderInline = true;
                    renderManagerView();
                });
                strip.appendChild(addPill);
            }

            if (state.toolbarOnlySite && hiddenToolbarCount > 0) {
                const hiddenNote = doc.createElement('span');
                hiddenNote.className = 'bt-toolbar-hidden-note';
                hiddenNote.dataset.toolbarHiddenCount = String(hiddenToolbarCount);
                hiddenNote.textContent = `${hiddenToolbarCount} hidden`;
                strip.appendChild(hiddenNote);
            }

            // Selected Folder Drawer
            const drawer = overlayEls.folderDrawer;
            const folderIdx = state.layout.findIndex(
                (n) => n.type === 'folder' && n.id === state.selectedFolderId
            );
            if (folderIdx === -1) {
                drawer.classList.add('hidden');
                clearNode(drawer);
                clearDropTarget(drawer);
            } else {
                const folder = state.layout[folderIdx];
                drawer.classList.remove('hidden');
                clearNode(drawer);

                bindDropTarget(
                    drawer,
                    `drawer-folder:${folder.id}`,
                    (payload) => {
                        if (payload.kind === 'toolbar-folder') {
                            return {
                                blocked: true,
                                hint: 'Folders cannot be nested inside folders',
                            };
                        }
                        if (payload.scriptId) {
                            return {
                                style: 'drop-active-folder',
                                hint: `Move to end of folder "${folder.name}"`,
                                accept: () => {
                                    const nextLayout = Core.moveScriptToFolder(
                                        state.layout,
                                        payload.scriptId,
                                        folder.id
                                    );
                                    emitStateChange({ layout: nextLayout });
                                    renderAll();
                                },
                            };
                        }
                        return null;
                    },
                    dndCtx
                );

                const hdr = doc.createElement('div');
                hdr.className = 'bt-row-between bt-row-wrap';
                const hdrLeft = doc.createElement('div');
                hdrLeft.className = 'bt-row-wrap';

                if (state.renamingFolderId === folder.id) {
                    hdrLeft.appendChild(
                        createInlineEditPill({
                            doc,
                            initialValue: folder.name,
                            placeholder: 'Folder name…',
                            onCommit: (val) => {
                                state.renamingFolderId = null;
                                if (val) {
                                    const nextLayout = Core.renameFolder(
                                        state.layout,
                                        folder.id,
                                        val
                                    );
                                    emitStateChange({ layout: nextLayout });
                                    renderAll();
                                } else {
                                    renderManagerView();
                                }
                            },
                            onCancel: () => {
                                state.renamingFolderId = null;
                                renderManagerView();
                            },
                        })
                    );
                } else {
                    const title = doc.createElement('span');
                    title.className = 'bt-inline-icon-wrap';
                    title.style.fontWeight = '600';
                    setIconLabel(title, doc, 'folder', folder.name, { size: 14 });

                    const count = doc.createElement('span');
                    count.className = 'bt-subtitle';
                    count.textContent = `(${folder.items.length})`;
                    hdrLeft.append(title, count);

                    hdrLeft.appendChild(
                        makeIconBtn(
                            doc,
                            'edit',
                            () => {
                                state.renamingFolderId = folder.id;
                                renderManagerView();
                            },
                            'Rename folder',
                            'rename-folder'
                        )
                    );

                    hdrLeft.appendChild(
                        makeIconBtn(
                            doc,
                            'trash',
                            () => {
                                openConfirmModal({
                                    title: 'Delete Folder',
                                    message:
                                        folder.items.length > 0
                                            ? `Delete folder "${folder.name}" and unplace its ${folder.items.length} script(s)? (The scripts remain in your Library.)`
                                            : `Delete empty folder "${folder.name}"?`,
                                    actionLabel: 'Delete',
                                    onConfirm: () => {
                                        const nextLayout = Core.deleteFolder(
                                            state.layout,
                                            folder.id
                                        );
                                        state.selectedFolderId = null;
                                        emitStateChange({ layout: nextLayout });
                                        renderAll();
                                        showToast(`Deleted folder "${folder.name}"`);
                                    },
                                });
                            },
                            'Delete folder',
                            'delete-folder',
                            true
                        )
                    );
                }

                const hdrHint = doc.createElement('span');
                hdrHint.className = 'bt-subtitle';
                hdrHint.textContent = 'Double-click chip to rename';
                hdr.append(hdrLeft, hdrHint);
                drawer.appendChild(hdr);

                const itemsRow = doc.createElement('div');
                itemsRow.className = 'bt-folder-items-row';
                if (folder.items.length === 0) {
                    const emptyMsg = doc.createElement('span');
                    emptyMsg.className = 'bt-subtitle';
                    emptyMsg.textContent =
                        'Empty folder — drag any Library or Toolbar script here (or onto the folder pill above).';
                    itemsRow.appendChild(emptyMsg);
                } else {
                    folder.items.forEach((item, iIdx) => {
                        const s = scriptsMap[item.scriptId];
                        const isEditingChip =
                            state.editingFolderItem?.folderId === folder.id &&
                            state.editingFolderItem?.index === iIdx;
                        if (isEditingChip) {
                            itemsRow.appendChild(
                                createInlineEditPill({
                                    doc,
                                    initialValue: item.label || s?.label || s?.name || '',
                                    placeholder: 'Item label…',
                                    onCommit: (val) => {
                                        const defaultLabel = s?.label || s?.name || '';
                                        const customLabel =
                                            val && val !== defaultLabel ? val : '';
                                        const nextLayout = Core.setScriptLabel(
                                            state.layout,
                                            {
                                                kind: 'folder',
                                                folderId: folder.id,
                                                index: iIdx,
                                            },
                                            customLabel
                                        );
                                        state.editingFolderItem = null;
                                        emitStateChange({ layout: nextLayout });
                                        renderAll();
                                    },
                                    onCancel: () => {
                                        state.editingFolderItem = null;
                                        renderManagerView();
                                    },
                                })
                            );
                        } else {
                            const chipLabel =
                                item.label || s?.label || s?.name || item.scriptId;
                            const chipMatchesSite = Boolean(
                                s && Core.scriptMatchesUrl(s, state.url)
                            );
                            const chip = doc.createElement('div');
                            chip.className = `pill-base bt-pill-draggable ${s?.removed ? 'bt-pill-removed' : ''} ${chipMatchesSite ? '' : 'bt-pill-dimmed'}`.trim();
                            chip.style.background = 'var(--bt-bg)';
                            chip.style.cursor = 'grab';
                            chip.dataset.folderItem = item.scriptId;
                            const chipPayload = {
                                kind: 'folder-item',
                                scriptId: item.scriptId,
                                folderId: folder.id,
                                index: iIdx,
                            };
                            attachDraggable(chip, chipPayload, overlayShadow, state.dragState);
                            attachTouchPointerDrag({
                                triggerEl: chip,
                                sourceEl: chip,
                                payload: chipPayload,
                                label: chipLabel,
                                root: overlayShadow,
                                doc,
                                dragState: state.dragState,
                            });

                            bindDropTarget(
                                chip,
                                `fitem:${folder.id}:${iIdx}`,
                                (payload, e) => {
                                    if (payload.kind === 'toolbar-folder') {
                                        return {
                                            blocked: true,
                                            hint: 'Folders cannot be nested inside folders',
                                        };
                                    }
                                    if (
                                        payload.kind === 'folder-item' &&
                                        payload.folderId === folder.id &&
                                        payload.index === iIdx
                                    ) {
                                        return null;
                                    }
                                    if (payload.scriptId) {
                                        const side = getHalfSide(chip, e);
                                        const targetIdx =
                                            side === 'before' ? iIdx : iIdx + 1;
                                        return {
                                            style:
                                                side === 'before'
                                                    ? 'drop-active-before'
                                                    : 'drop-active-after',
                                            hint: `Place ${side === 'before' ? 'before' : 'after'} "${chipLabel}" in "${folder.name}"`,
                                            accept: () => {
                                                const nextLayout = Core.moveScriptToFolder(
                                                    state.layout,
                                                    payload.scriptId,
                                                    folder.id,
                                                    targetIdx
                                                );
                                                emitStateChange({ layout: nextLayout });
                                                renderAll();
                                            },
                                        };
                                    }
                                    return null;
                                },
                                dndCtx
                            );

                            const lbl = doc.createElement('span');
                            if (s?.removed) {
                                lbl.className = 'bt-inline-icon-wrap';
                                lbl.append(chipLabel, createIconSvg(doc, 'warning', { size: 13 }));
                            } else {
                                lbl.textContent = chipLabel;
                            }
                            lbl.title = 'Double-click to customize item label';
                            lbl.addEventListener('dblclick', (e) => {
                                e.stopPropagation();
                                state.editingFolderItem = {
                                    folderId: folder.id,
                                    index: iIdx,
                                };
                                renderManagerView();
                            });
                            chip.appendChild(lbl);

                            const renameChipBtn = doc.createElement('button');
                            renameChipBtn.type = 'button';
                            renameChipBtn.className = 'bt-status-slot bt-inline-rename-btn';
                            renameChipBtn.dataset.action = 'rename-folder-item';
                            renameChipBtn.title = 'Rename chip';
                            renameChipBtn.setAttribute('aria-label', 'Rename chip');
                            renameChipBtn.appendChild(createIconSvg(doc, 'edit', { size: 12 }));
                            renameChipBtn.addEventListener('click', (e) => {
                                e.stopPropagation();
                                state.editingFolderItem = {
                                    folderId: folder.id,
                                    index: iIdx,
                                };
                                renderManagerView();
                            });
                            chip.appendChild(renameChipBtn);

                            const rmBtn = doc.createElement('button');
                            rmBtn.type = 'button';
                            rmBtn.className = 'bt-status-slot bt-remove-chip-btn';
                            rmBtn.dataset.action = 'remove-from-folder';
                            rmBtn.title = 'Remove from folder';
                            rmBtn.setAttribute('aria-label', 'Remove from folder');
                            rmBtn.appendChild(createIconSvg(doc, 'close', { size: 12 }));
                            rmBtn.addEventListener('click', (e) => {
                                e.stopPropagation();
                                const nextLayout = Core.removeFolderItem(
                                    state.layout,
                                    folder.id,
                                    iIdx
                                );
                                emitStateChange({ layout: nextLayout });
                                renderAll();
                            });
                            chip.appendChild(rmBtn);

                            itemsRow.appendChild(chip);
                        }
                    });
                }
                drawer.appendChild(itemsRow);
            }

            // Library Grid (also acts as drop-back target to unpin or remove from folder)
            bindDropTarget(
                overlayEls.librarySection,
                'library-unpin',
                (payload) => {
                    if (payload.kind === 'toolbar-script') {
                        const node = state.layout[payload.index];
                        const s = scriptsMap[payload.scriptId];
                        const label =
                            (node && node.type === 'script' && node.label) ||
                            s?.label ||
                            s?.name ||
                            payload.scriptId;
                        return {
                            style: 'drop-active-zone',
                            hint: `Unpin "${label}" from Toolbar`,
                            accept: () => {
                                const nextLayout = Core.toggleToolbarPin(
                                    state.layout,
                                    payload.scriptId
                                );
                                emitStateChange({ layout: nextLayout });
                                renderAll();
                            },
                        };
                    }
                    if (payload.kind === 'folder-item') {
                        const folder = state.layout.find(
                            (n) => n.type === 'folder' && n.id === payload.folderId
                        );
                        const item = folder?.items?.[payload.index];
                        const s = scriptsMap[payload.scriptId];
                        const label =
                            item?.label || s?.label || s?.name || payload.scriptId;
                        const folderName = folder?.name || 'folder';
                        return {
                            style: 'drop-active-zone',
                            hint: `Remove "${label}" from "${folderName}"`,
                            accept: () => {
                                const nextLayout = Core.removeFolderItem(
                                    state.layout,
                                    payload.folderId,
                                    payload.index
                                );
                                emitStateChange({ layout: nextLayout });
                                renderAll();
                            },
                        };
                    }
                    return null;
                },
                dndCtx
            );
            const grid = overlayEls.libraryGrid;
            syncLibraryGridDragging(overlayShadow, state.dragState);
            clearNode(grid);

            const parsedQuery = Core.parseSearchQuery(state.mgrSearch, 'manager');
            const allScripts = Object.values(scriptsMap);
            const siteBase = state.mgrOnlySite
                ? allScripts.filter((s) => Core.scriptMatchesUrl(s, state.url))
                : allScripts;

            // Update filter chip counts & orthogonal Matches this page pill
            if (overlayEls.mgrChips) {
                const counts = {
                    all: siteBase.length,
                    pinned: 0,
                    folder: 0,
                    local: 0,
                    unplaced: 0,
                };
                for (const s of siteBase) {
                    const pl = Core.getPlacement(state.layout, s.id);
                    if (pl?.kind === 'toolbar') {
                        counts.pinned += 1;
                    } else if (pl?.kind === 'folder') {
                        counts.folder += 1;
                    } else {
                        counts.unplaced += 1;
                    }
                    if (s.source === 'local') {
                        counts.local += 1;
                    }
                }
                const labels = {
                    all: `All (${counts.all})`,
                    pinned: `Pinned (${counts.pinned})`,
                    folder: `In Folders (${counts.folder})`,
                    local: `Local (${counts.local})`,
                    unplaced: `Unplaced (${counts.unplaced})`,
                };
                overlayEls.mgrChips.querySelectorAll('[data-mgr-chip]').forEach((btn) => {
                    const scope = btn.dataset.mgrChip;
                    btn.textContent = labels[scope] || btn.textContent;
                    btn.classList.toggle(
                        'bt-palette-chip-active',
                        scope === parsedQuery.chipScope
                    );
                });
            }
            if (overlayEls.mgrOnlySite) {
                overlayEls.mgrOnlySite.setAttribute(
                    'aria-pressed',
                    state.mgrOnlySite ? 'true' : 'false'
                );
                overlayEls.mgrOnlySite.classList.toggle(
                    'bt-site-toggle-active',
                    state.mgrOnlySite
                );
                setIconLabel(
                    overlayEls.mgrOnlySite,
                    doc,
                    state.mgrOnlySite ? 'check' : 'globe',
                    'Matches this page',
                    { size: 13 }
                );
            }

            // Update ? Search Help popover
            const mgrHelpPop = overlayEls.mgrSearchHelpPopover;
            const mgrHelpOpen = state.openInfoId === 'mgr-search-help';
            if (overlayEls.mgrSearchHelpBtn) {
                overlayEls.mgrSearchHelpBtn.classList.toggle('bt-help-btn-active', mgrHelpOpen);
            }
            if (mgrHelpPop) {
                mgrHelpPop.classList.toggle('hidden', !mgrHelpOpen);
                if (mgrHelpOpen) {
                    renderSearchHelpPopover(mgrHelpPop, 'manager', (example) => {
                        state.mgrSearch = example;
                        state.openInfoId = null;
                        state.openInfoTriggerEl = null;
                        if (overlayEls.mgrSearch) {
                            overlayEls.mgrSearch.value = example;
                        }
                        renderManagerView();
                        focusMgrSearchIfDesktop();
                    });
                }
            }

            const filtered = siteBase.filter((s) =>
                Core.matchesScriptSearch(s, parsedQuery, {
                    packs: state.packs,
                    layout: state.layout,
                })
            );

            const packPop = overlayEls.packInfoPopover;
            const openPackId =
                typeof state.openInfoId === 'string' && state.openInfoId.startsWith('pack-info:')
                    ? state.openInfoId.slice(10)
                    : null;
            const openPack = openPackId && state.packs[openPackId] ? state.packs[openPackId] : null;
            let activePackTriggerBtn = null;
            if (packPop) {
                packPop.classList.toggle('hidden', !openPack);
                clearNode(packPop);
                if (openPack) {
                    const p = openPack;
                    const topRow = doc.createElement('div');
                    topRow.className = 'bt-row-between';
                    const pName = doc.createElement('span');
                    pName.style.fontWeight = '600';
                    pName.textContent = p.name || p.id;
                    const pVer = doc.createElement('span');
                    pVer.className = 'bt-subtitle';
                    pVer.textContent = [
                        p.version ? `v${p.version}` : '',
                        p.author ? `by ${p.author}` : '',
                    ]
                        .filter(Boolean)
                        .join(' · ');
                    topRow.append(pName, pVer);

                    const pDesc = doc.createElement('div');
                    pDesc.className = 'bt-subtitle';
                    const scriptCount = p.scripts ? Object.keys(p.scripts).length : 0;
                    pDesc.textContent = `${p.description || ''} • ${scriptCount} scripts`;

                    const pIdLine = doc.createElement('div');
                    pIdLine.className = 'bt-subtitle';
                    pIdLine.style.fontFamily = 'monospace';
                    pIdLine.textContent = `ID: ${p.id}`;

                    packPop.append(topRow, pDesc, pIdLine);
                    if (p.homepage) {
                        const pLink = doc.createElement('a');
                        pLink.href = p.homepage;
                        pLink.target = '_blank';
                        pLink.rel = 'noreferrer';
                        pLink.className = 'bt-ext-link';
                        pLink.style.color = 'var(--bt-link)';
                        setIconLabel(pLink, doc, 'external-link', p.homepage, {
                            size: 12,
                            iconPos: 'right',
                        });
                        packPop.appendChild(pLink);
                    }
                }
            }

            let pendingCardPopover = null;
            const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''));

            const buildLibraryCard = (s, groupHdr = null) => {
                const placed = Core.getPlacement(state.layout, s.id);
                const packMeta = s.packId ? state.packs[s.packId] : null;

                const card = doc.createElement('div');
                card.className = `bt-library-card ${s.removed ? 'bt-library-card-removed' : ''}`.trim();
                card.dataset.libraryCard = s.id;
                card.dataset.tooltipSuppressed =
                    state.openInfoId === s.id || Boolean(state.dragState.dragPayload)
                        ? 'true'
                        : 'false';
                if (state.openInfoId === s.id) {
                    card.style.zIndex = '35';
                }
                const info = doc.createElement('div');
                info.className = 'bt-card-left';
                const grip = doc.createElement('span');
                grip.className = 'bt-grip';
                grip.title = 'Drag to Toolbar or Folder';
                grip.appendChild(createIconSvg(doc, 'grip', { size: 14 }));
                attachDraggable(
                    card,
                    { kind: 'library-script', scriptId: s.id },
                    overlayShadow,
                    state.dragState,
                    grip
                );
                attachTouchPointerDrag({
                    triggerEl: grip,
                    sourceEl: card,
                    payload: { kind: 'library-script', scriptId: s.id },
                    label: s.name,
                    root: overlayShadow,
                    doc,
                    dragState: state.dragState,
                });
                info.appendChild(grip);

                if (s.removed) {
                    const warnSlot = doc.createElement('span');
                    warnSlot.className = 'bt-status-slot';
                    warnSlot.style.color = 'var(--bt-amber)';
                    warnSlot.title = 'Removed from pack update';
                    warnSlot.appendChild(createIconSvg(doc, 'warning', { size: 14 }));
                    info.appendChild(warnSlot);
                } else {
                    const isOnToolbar = placed?.kind === 'toolbar';
                    const starBtn = doc.createElement('button');
                    starBtn.type = 'button';
                    starBtn.className = `bt-status-slot bt-star-btn ${isOnToolbar ? 'bt-star-active' : ''}`.trim();
                    starBtn.title = isOnToolbar
                        ? 'Pinned to Toolbar (click to unpin)'
                        : 'Pin directly to Toolbar';
                    starBtn.setAttribute(
                        'aria-label',
                        isOnToolbar ? 'Unpin from Toolbar' : 'Pin directly to Toolbar'
                    );
                    starBtn.appendChild(createIconSvg(doc, 'star', { size: 14 }));
                    starBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const nextLayout = Core.toggleToolbarPin(state.layout, s.id);
                        emitStateChange({ layout: nextLayout });
                        renderAll();
                    });
                    info.appendChild(starBtn);
                }

                const textWrap = doc.createElement('div');
                textWrap.style.minWidth = '0';
                textWrap.style.flex = '1 1 auto';

                const titleRow = doc.createElement('div');
                titleRow.className = 'bt-card-title-row';
                const titleSpan = doc.createElement('span');
                titleSpan.className = 'bt-card-title';
                titleSpan.textContent = s.name;
                titleRow.appendChild(titleSpan);

                const cardTooltip = doc.createElement('div');
                cardTooltip.className = 'bt-card-tooltip';
                cardTooltip.setAttribute('aria-hidden', 'true');
                cardTooltip.textContent = s.name;

                const syncCardTooltip = () => {
                    const suppressed =
                        Boolean(state.openInfoId) || Boolean(state.dragState.dragPayload);
                    card.dataset.tooltipSuppressed = suppressed ? 'true' : 'false';
                    const titleWidth = Number(titleSpan.clientWidth) || 0;
                    const titleScroll = Number(titleSpan.scrollWidth) || 0;
                    card.dataset.truncated =
                        titleWidth > 0 && titleScroll > titleWidth + 1 ? 'true' : 'false';
                    let tooltipPos = 'top';
                    if (typeof card.getBoundingClientRect === 'function') {
                        const cardRect = card.getBoundingClientRect();
                        if (cardRect && typeof cardRect.top === 'number') {
                            const topBoundaries = [];
                            const stickyEl = overlayEls?.stickySection;
                            const bodyEl = overlayEls?.managerBody;
                            const libEl = overlayEls?.librarySection;
                            if (stickyEl && typeof stickyEl.getBoundingClientRect === 'function') {
                                const r = stickyEl.getBoundingClientRect();
                                if (r && typeof r.bottom === 'number') {
                                    topBoundaries.push(r.bottom);
                                }
                            }
                            if (bodyEl && typeof bodyEl.getBoundingClientRect === 'function') {
                                const r = bodyEl.getBoundingClientRect();
                                if (r && typeof r.top === 'number') {
                                    topBoundaries.push(r.top);
                                }
                            }
                            if (libEl && typeof libEl.getBoundingClientRect === 'function') {
                                const r = libEl.getBoundingClientRect();
                                if (r && typeof r.top === 'number') {
                                    topBoundaries.push(r.top);
                                }
                            }
                            if (groupHdr && typeof groupHdr.getBoundingClientRect === 'function') {
                                const r = groupHdr.getBoundingClientRect();
                                if (r && typeof r.bottom === 'number') {
                                    topBoundaries.push(r.bottom);
                                }
                            }
                            if (topBoundaries.length > 0) {
                                const topBoundary = Math.max(...topBoundaries);
                                const tooltipHeight =
                                    typeof cardTooltip.getBoundingClientRect === 'function'
                                        ? Number(cardTooltip.getBoundingClientRect()?.height) || 0
                                        : 0;
                                const minClearance = Math.max(44, tooltipHeight + 10);
                                if (cardRect.top - topBoundary < minClearance) {
                                    tooltipPos = 'bottom';
                                }
                            }
                        }
                    }
                    card.dataset.tooltipPos = tooltipPos;
                };
                let isCardHovered = false;
                let isCardFocused = false;
                const syncActiveTooltipRegistration = () => {
                    if (isCardHovered || isCardFocused) {
                        activeTooltipSyncs.add(syncCardTooltip);
                    } else {
                        activeTooltipSyncs.delete(syncCardTooltip);
                    }
                };
                card.addEventListener('mouseenter', () => {
                    isCardHovered = true;
                    syncActiveTooltipRegistration();
                    syncCardTooltip();
                });
                card.addEventListener('mouseleave', () => {
                    isCardHovered = false;
                    syncActiveTooltipRegistration();
                });
                card.addEventListener('focusin', () => {
                    isCardFocused = true;
                    syncActiveTooltipRegistration();
                    syncCardTooltip();
                });
                card.addEventListener('focusout', (e) => {
                    const nextTarget = e?.relatedTarget || null;
                    if (
                        nextTarget &&
                        typeof card.contains === 'function' &&
                        card.contains(nextTarget)
                    ) {
                        return;
                    }
                    isCardFocused = false;
                    syncActiveTooltipRegistration();
                });

                textWrap.appendChild(titleRow);
                info.appendChild(textWrap);
                card.appendChild(info);
                card.appendChild(cardTooltip);

                const rightMeta = doc.createElement('div');
                rightMeta.className = 'bt-card-meta';

                if (!s.removed && placed?.kind === 'folder') {
                    const fldBtn = doc.createElement('button');
                    fldBtn.type = 'button';
                    fldBtn.className = 'bt-badge bt-badge-folder bt-inline-icon-wrap';
                    fldBtn.dataset.folderBadge = placed.folderId;
                    fldBtn.title = `Open folder "${placed.folderName}" above (drag to another folder or Toolbar to move)`;
                    setIconLabel(fldBtn, doc, 'folder', placed.folderName, { size: 12 });
                    fldBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        state.selectedFolderId = placed.folderId;
                        renderManagerView();
                    });
                    rightMeta.appendChild(fldBtn);
                }

                if (s.source === 'local') {
                    rightMeta.appendChild(
                        makeIconBtn(
                            doc,
                            'edit',
                            () => openEditorModal(s.id),
                            'Edit local script',
                            'edit-local'
                        )
                    );
                    rightMeta.appendChild(
                        makeIconBtn(
                            doc,
                            'trash',
                            () => {
                                openConfirmModal({
                                    title: 'Delete Local Script',
                                    message: `Permanently delete "${s.name}"? This will also remove it from your Toolbar or Folders.`,
                                    actionLabel: 'Delete',
                                    onConfirm: () => {
                                        const deleted = Core.deleteLocalScript(
                                            state.localScripts,
                                            state.layout,
                                            s.id
                                        );
                                        emitStateChange({
                                            localScripts: deleted.localScripts,
                                            layout: deleted.layout,
                                        });
                                        renderAll();
                                        showToast(`Deleted local script "${s.name}"`);
                                    },
                                });
                            },
                            'Delete local script',
                            'delete-script',
                            true
                        )
                    );
                } else if (s.removed) {
                    rightMeta.appendChild(
                        makeIconBtn(
                            doc,
                            'trash',
                            () => {
                                openConfirmModal({
                                    title: 'Delete Orphaned Pack Script',
                                    message: `Permanently delete "${s.name}" from your Toolbar and PackCache? Its cached code will no longer be recoverable.`,
                                    actionLabel: 'Delete',
                                    onConfirm: () => {
                                        const packId = s.packId;
                                        const packCache = state.packs[packId];
                                        const removed =
                                            Core.removeOrphanedPackScriptFully(
                                                packCache,
                                                state.layout,
                                                s.id
                                            );
                                        const nextPacks = { ...state.packs };
                                        if (packId && removed.packCache) {
                                            nextPacks[packId] = removed.packCache;
                                        }
                                        emitStateChange({
                                            packs: nextPacks,
                                            layout: removed.layout,
                                        });
                                        renderAll();
                                        showToast('Deleted from Toolbar and PackCache');
                                    },
                                });
                            },
                            'Delete orphaned script',
                            'delete-script',
                            true
                        )
                    );
                }

                const infoBtn = doc.createElement('button');
                infoBtn.type = 'button';
                infoBtn.className = `bt-mini-btn bt-mini-btn-square ${state.openInfoId === s.id ? 'bt-mini-btn-active' : ''}`.trim();
                infoBtn.dataset.action = 'script-info';
                infoBtn.setAttribute('aria-label', 'Script details');
                infoBtn.appendChild(createActionIconSvg(doc, 'info'));
                infoBtn.title = s.removed
                    ? 'Removed from pack — click for details & Convert'
                    : s.description || s.match.join(', ');
                if (
                    state.openInfoId === s.id &&
                    state.openInfoTriggerEl &&
                    Object.prototype.hasOwnProperty.call(
                        state.openInfoTriggerEl,
                        'getBoundingClientRect'
                    )
                ) {
                    infoBtn.getBoundingClientRect =
                        state.openInfoTriggerEl.getBoundingClientRect;
                }
                infoBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const opening = state.openInfoId !== s.id;
                    state.openInfoId = opening ? s.id : null;
                    state.openInfoTriggerEl = opening ? infoBtn : null;
                    renderManagerView();
                });
                rightMeta.appendChild(infoBtn);
                card.appendChild(rightMeta);

                let openPop = null;
                if (state.openInfoId === s.id) {
                    const pop = doc.createElement('div');
                    pop.className = 'bt-popover';

                    if (s.removed) {
                        const remNotice = doc.createElement('div');
                        remNotice.className = 'bt-inline-icon-wrap';
                        remNotice.style.color = 'var(--bt-amber)';
                        remNotice.style.fontWeight = '600';
                        setIconLabel(remNotice, doc, 'warning', 'Removed from bundled pack', {
                            size: 13,
                        });
                        pop.appendChild(remNotice);
                    }

                    const popTitle = doc.createElement('div');
                    popTitle.style.fontWeight = '600';
                    popTitle.textContent = s.name;

                    const popDesc = doc.createElement('div');
                    popDesc.className = 'bt-subtitle';
                    popDesc.textContent = s.description || 'No description provided.';

                    const popSrc = doc.createElement('div');
                    popSrc.className = 'bt-subtitle';
                    popSrc.append('Source: ');
                    const popSrcStrong = doc.createElement('strong');
                    popSrcStrong.textContent = packMeta ? packMeta.name : 'Local Script';
                    popSrc.appendChild(popSrcStrong);
                    if (packMeta) {
                        popSrc.append(` v${packMeta.version}`);
                    }

                    const popMeta = doc.createElement('div');
                    popMeta.className = 'bt-subtitle';
                    popMeta.style.fontFamily = 'monospace';
                    popMeta.style.wordBreak = 'break-all';
                    const effectiveLabel = placed?.label || s.label || '';
                    popMeta.textContent = effectiveLabel
                        ? `ID: ${s.id} · Label: ${effectiveLabel}`
                        : `ID: ${s.id}`;

                    const popMatches = doc.createElement('div');
                    popMatches.className = 'bt-subtitle';
                    popMatches.style.fontFamily = 'monospace';
                    popMatches.style.wordBreak = 'break-all';
                    popMatches.style.paddingTop = '4px';
                    popMatches.style.borderTop = '1px solid var(--bt-border)';
                    s.match.forEach((pattern, mIdx) => {
                        if (mIdx > 0) {
                            popMatches.appendChild(doc.createElement('br'));
                        }
                        popMatches.append(pattern);
                    });

                    pop.append(popTitle, popDesc, popSrc, popMeta, popMatches);

                    if (s.source !== 'local') {
                        const popActions = doc.createElement('div');
                        popActions.className = 'bt-row-wrap';
                        popActions.style.paddingTop = '6px';
                        popActions.style.borderTop = '1px solid var(--bt-border)';
                        const viewCodeBtn = makeMiniBtn(
                            doc,
                            '',
                            () => openReadOnlyPackCodeModal(s),
                            false,
                            'Inspect script code (read-only)'
                        );
                        viewCodeBtn.classList.add('bt-inline-icon-wrap');
                        viewCodeBtn.dataset.action = 'view-code';
                        setIconLabel(viewCodeBtn, doc, 'code', 'View code', { size: 13 });
                        popActions.appendChild(viewCodeBtn);
                        if (s.removed) {
                            popActions.appendChild(
                                makeMiniBtn(
                                    doc,
                                    'Convert to Local',
                                    () => convertRemovedPackScript(s),
                                    true
                                )
                            );
                        } else {
                            popActions.appendChild(
                                makeMiniBtn(
                                    doc,
                                    'Duplicate as Local',
                                    () => duplicatePackScriptToEditor(s),
                                    false
                                )
                            );
                        }
                        pop.appendChild(popActions);
                    }

                    pop.draggable = false;
                    pop.addEventListener('dragstart', (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                    });
                    pop.addEventListener('click', (e) => e.stopPropagation());
                    card.appendChild(pop);
                    openPop = pop;
                }

                if (openPop) {
                    pendingCardPopover = { pop: openPop, btn: infoBtn };
                }
                return card;
            };

            const appendGroupSection = (titleText, metaText, items, packId = null) => {
                const section = doc.createElement('section');
                section.className = 'bt-lib-group';

                const hdr = doc.createElement('div');
                hdr.className = 'bt-group-hdr';
                if (packId) {
                    hdr.dataset.packSection = packId;
                }

                const left = doc.createElement('div');
                left.className = 'bt-group-hdr-left';
                const titleEl = doc.createElement('span');
                titleEl.className = 'bt-group-title';
                titleEl.textContent = titleText;
                left.appendChild(titleEl);
                if (metaText) {
                    const metaEl = doc.createElement('span');
                    metaEl.className = 'bt-group-meta';
                    metaEl.textContent = metaText;
                    left.appendChild(metaEl);
                }

                if (packId) {
                    const pInfoBtn = doc.createElement('button');
                    pInfoBtn.type = 'button';
                    pInfoBtn.className = `bt-mini-btn bt-mini-btn-square ${openPackId === packId ? 'bt-mini-btn-active' : ''}`.trim();
                    pInfoBtn.dataset.packInfo = packId;
                    pInfoBtn.setAttribute('aria-label', 'Pack details');
                    pInfoBtn.appendChild(createActionIconSvg(doc, 'info'));
                    pInfoBtn.title = 'Pack details';
                    pInfoBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const targetId = `pack-info:${packId}`;
                        const opening = state.openInfoId !== targetId;
                        state.openInfoId = opening ? targetId : null;
                        state.openInfoTriggerEl = opening ? pInfoBtn : null;
                        renderManagerView();
                    });
                    if (openPackId === packId) {
                        activePackTriggerBtn = pInfoBtn;
                    }
                    left.appendChild(pInfoBtn);
                }

                const right = doc.createElement('div');
                right.className = 'bt-group-hdr-left';
                const countEl = doc.createElement('span');
                countEl.className = 'bt-group-count';
                countEl.textContent = String(items.length);
                right.appendChild(countEl);

                hdr.append(left, right);
                section.appendChild(hdr);

                const groupGrid = doc.createElement('div');
                groupGrid.className = 'bt-group-grid';
                items.forEach((s) => groupGrid.appendChild(buildLibraryCard(s, hdr)));
                section.appendChild(groupGrid);
                grid.appendChild(section);
            };

            if (!filtered.length) {
                const empty = doc.createElement('div');
                empty.className = 'bt-subtitle';
                empty.style.padding = '16px';
                empty.style.textAlign = 'center';
                empty.textContent = 'No matching scripts.';
                grid.appendChild(empty);
            } else {
                const localItems = filtered
                    .filter((s) => s.source === 'local')
                    .sort(byName);
                if (localItems.length) {
                    appendGroupSection('Local Scripts', 'Custom bookmarklets', localItems, null);
                }

                const packIds = [...new Set(filtered.filter((s) => s.packId).map((s) => s.packId))]
                    .sort((a, b) =>
                        String(state.packs[a]?.name || a).localeCompare(
                            String(state.packs[b]?.name || b)
                        )
                    );
                packIds.forEach((pid) => {
                    const p = state.packs[pid];
                    const items = filtered.filter((s) => s.packId === pid).sort(byName);
                    const meta = [
                        p?.version ? `v${p.version}` : '',
                        p?.author ? `by ${p.author}` : '',
                    ]
                        .filter(Boolean)
                        .join(' · ');
                    appendGroupSection(p?.name || pid, meta, items, pid);
                });
            }

            if (overlayEls.managerBody) {
                overlayEls.managerBody.scrollTop = prevScrollTop;
            }
            if (overlayEls.librarySection) {
                overlayEls.librarySection.scrollTop = prevLibScrollTop;
            }
            if (mgrHelpOpen && mgrHelpPop && overlayEls.mgrSearchHelpBtn) {
                positionPopoverInViewport(mgrHelpPop, overlayEls.mgrSearchHelpBtn, win, doc, {
                    align: 'right',
                });
            } else if (openPack && packPop && activePackTriggerBtn) {
                positionPopoverInViewport(packPop, activePackTriggerBtn, win, doc);
            } else if (pendingCardPopover) {
                positionPopoverInViewport(
                    pendingCardPopover.pop,
                    pendingCardPopover.btn,
                    win,
                    doc,
                    { align: 'right' }
                );
            }
        }

        function renderAll() {
            renderToolbarView();
            if (overlayHost) {
                renderPaletteView();
                renderManagerView();
                renderSettingsView();
            }
        }

        function closeSettings() {
            state.settingsOpen = false;
            if (overlayEls && overlayEls.settingsBackdrop) {
                overlayEls.settingsBackdrop.classList.add('hidden');
            }
        }

        function resetSubModalsAndInlineEdits() {
            activeTooltipSyncs.clear();
            if (state.dragState.cancelTouchDrag) {
                state.dragState.cancelTouchDrag();
            }
            closeSettings();
            closeEditorModal();
            closeExportModal();
            closeImportModal();
            closeConfirmModal();
            closeToolbarDropdown();
            state.openInfoId = null;
            state.openInfoTriggerEl = null;
            state.recordingHotkey = false;
            state.addingFolderInline = false;
            state.renamingFolderId = null;
            state.editingLabelIndex = null;
            state.editingFolderItem = null;
        }

        function openSettings() {
            ensureOverlayMounted();
            resetSubModalsAndInlineEdits();
            state.settingsOpen = true;
            state.paletteOpen = false;
            state.paletteSubView = null;
            state.paletteReturnState = null;
            pendingPaletteScrollTop = null;
            renderAll();
        }

        function openPalette() {
            ensureOverlayMounted();
            resetSubModalsAndInlineEdits();
            state.paletteOpen = true;
            state.paletteSubView = null;
            state.paletteReturnState = null;
            pendingPaletteScrollTop = 0;
            lastPaletteTouchAt = 0;
            state.managerOpen = false;
            state.paletteQuery = '';
            state.paletteIndex = 0;
            if (overlayEls && overlayEls.paletteSearch) {
                overlayEls.paletteSearch.value = '';
            }
            renderAll();
            setTimeout(() => {
                if (
                    overlayEls &&
                    overlayEls.paletteSearch &&
                    typeof overlayEls.paletteSearch.focus === 'function'
                ) {
                    overlayEls.paletteSearch.focus();
                }
            }, 20);
        }

        function openManager() {
            ensureOverlayMounted();
            resetSubModalsAndInlineEdits();
            state.managerOpen = true;
            state.paletteOpen = false;
            state.paletteSubView = null;
            state.paletteReturnState = null;
            pendingPaletteScrollTop = null;
            renderAll();
        }

        function showToast(message) {
            ensureOverlayMounted();
            if (!overlayEls || !overlayEls.toast) {
                return;
            }
            overlayEls.toast.textContent = String(message || '');
            overlayEls.toast.classList.remove('hidden');
            clearTimeout(toastTimer);
            toastTimer = setTimeout(() => {
                if (overlayEls && overlayEls.toast) {
                    overlayEls.toast.classList.add('hidden');
                }
            }, 2600);
        }

        function update(nextState = {}) {
            if (nextState && typeof nextState === 'object') {
                if (typeof nextState.url === 'string') {
                    state.url = nextState.url;
                }
                if (nextState.packs && typeof nextState.packs === 'object') {
                    state.packs = { ...nextState.packs };
                }
                if (nextState.localScripts && typeof nextState.localScripts === 'object') {
                    state.localScripts = { ...nextState.localScripts };
                }
                if (Array.isArray(nextState.layout)) {
                    state.layout = nextState.layout;
                }
                if (nextState.recents && typeof nextState.recents === 'object') {
                    state.recents = { ...nextState.recents };
                }
                if (nextState.settings && typeof nextState.settings === 'object') {
                    state.settings = Core.normalizeSettings({
                        ...state.settings,
                        ...nextState.settings,
                    });
                }
            }
            renderAll();
        }

        function isRecordingHotkey() {
            return Boolean(state.recordingHotkey);
        }

        function handleViewportChange() {
            if (toolbarMounted) {
                renderToolbarView();
            }
        }

        if (win && typeof win.addEventListener === 'function') {
            win.addEventListener('resize', handleViewportChange);
            win.addEventListener('orientationchange', handleViewportChange);
        }

        function destroy() {
            activeTooltipSyncs.clear();
            clearTimeout(toastTimer);
            clearTimeout(suppressHandleClickTimer);
            cancelDockHoverCollapse();
            clearTimeout(folderHoverOpenTimer);
            folderHoverOpenTimer = null;
            clearTimeout(folderHoverCloseTimer);
            folderHoverCloseTimer = null;
            if (activeDockDrag && typeof activeDockDrag.cleanup === 'function') {
                activeDockDrag.cleanup();
            }
            if (state.dragState.cancelTouchDrag) {
                state.dragState.cancelTouchDrag();
            }
            unmountToolbarHost();
            if (overlayHost) {
                if (typeof overlayHost.remove === 'function') {
                    overlayHost.remove();
                } else if (overlayHost.parentNode) {
                    overlayHost.parentNode.removeChild(overlayHost);
                }
            }
            if (doc && typeof doc.removeEventListener === 'function') {
                doc.removeEventListener('click', handleDocumentClick);
                doc.removeEventListener('keydown', handleDocumentKeydown);
            }
            if (win && typeof win.removeEventListener === 'function') {
                win.removeEventListener('resize', handleViewportChange);
                win.removeEventListener('orientationchange', handleViewportChange);
            }
        }

        // Initial render of Toolbar (does NOT create overlayHost until openPalette/openManager/showToast is called)
        renderToolbarView();

        return Object.freeze({
            update,
            openPalette,
            openManager,
            openSettings,
            showToast,
            isRecordingHotkey,
            destroy,
            isToolbarMounted: () => toolbarMounted,
            getToolbarHost: () => toolbarHost,
            getOverlayHost: () => overlayHost,
            getToolbarShadowRoot: () => toolbarShadow,
            getOverlayShadowRoot: () => overlayShadow,
        });
    }

    return Object.freeze({
        DEFAULT_DRAG_HINT,
        buildStyles,
        createInlineEditPill,
        bindDropTarget,
        clearDropTarget,
        positionPopoverInViewport,
        createToolbarUI,
    });
})();

const createToolbarUI = BookmarkletToolbarUI.createToolbarUI;

try {
    if (typeof module === 'object' && module && module.exports) {
        module.exports = BookmarkletToolbarUI;
    }
} catch {}
