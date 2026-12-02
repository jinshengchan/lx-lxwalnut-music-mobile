import { useLayoutEffect, useState, type RefObject } from 'react';
import { GLOW_WORD_ACTIVE_SCALE } from '../src/components/visualizer/glowWordVariants';
import { OVERLAP_FIT_LINE_ATTRIBUTE } from '../src/components/visualizer/useOverlapFit';

interface WordPose {
    x: number;
    y: number;
    scale: number;
}

// Framer Motion springs can briefly exceed their target scale.
const WORD_SCALE_HEADROOM = 1.06;
const VIEWPORT_INSET = 8;

export function useClassicViewportFit(
    enabled: boolean,
    lineKey: number | undefined,
    areaRef: RefObject<HTMLElement | null>,
    words: readonly WordPose[],
    viewportWidth: number,
    viewportHeight: number,
    breathing?: { y: number[]; scale: number[] },
) {
    const [fit, setFit] = useState('');

    useLayoutEffect(() => {
        const area = areaRef.current;
        const viewport = area?.offsetParent;
        if (!enabled || !area || !(viewport instanceof HTMLElement) || lineKey == null) return;
        const line = area.querySelector<HTMLElement>(`[${OVERLAP_FIT_LINE_ATTRIBUTE}="${lineKey}"]`);
        if (!line || !words.length || line.children.length !== words.length) return;

        // Measure layout boxes. Measuring transformed pixels would depend on which word is lit.
        let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
        const centerX = area.offsetWidth / 2;
        const centerY = area.offsetHeight / 2;
        for (const [index, pose] of words.entries()) {
            const box = line.children[index] as HTMLElement;
            const halfWidth = box.offsetWidth / 2;
            const halfHeight = box.offsetHeight / 2;
            const x = line.offsetLeft + box.offsetLeft + halfWidth + pose.x - centerX;
            const y = line.offsetTop + box.offsetTop + halfHeight + pose.y - centerY;
            const peak = pose.scale * GLOW_WORD_ACTIVE_SCALE * WORD_SCALE_HEADROOM;
            left = Math.min(left, x - halfWidth * peak);
            right = Math.max(right, x + halfWidth * peak);
            top = Math.min(top, y - halfHeight * peak);
            bottom = Math.max(bottom, y + halfHeight * peak);
        }

        const pulse = Math.max(1, ...breathing?.scale ?? []);
        left = Math.min(left, left * pulse);
        right = Math.max(right, right * pulse);
        top = Math.min(top, top * pulse) + Math.min(0, ...breathing?.y ?? []);
        bottom = Math.max(bottom, bottom * pulse) + Math.max(0, ...breathing?.y ?? []);

        const width = viewport.clientWidth - VIEWPORT_INSET * 2;
        const height = viewport.clientHeight - VIEWPORT_INSET * 2;
        if (width <= 0 || height <= 0) return;
        const scale = Math.min(1, width / (right - left), height / (bottom - top));
        const limitX = VIEWPORT_INSET - area.offsetLeft - centerX;
        const limitY = VIEWPORT_INSET - area.offsetTop - centerY;
        const x = Math.min(Math.max(0, limitX - left * scale), limitX + width - right * scale);
        const y = Math.min(Math.max(0, limitY - top * scale), limitY + height - bottom * scale);
        setFit(scale === 1 && x === 0 && y === 0 ? '' : `translate(${x}px, ${y}px) scale(${scale})`);
    }, [enabled, lineKey, areaRef, words, viewportWidth, viewportHeight, breathing]);

    return enabled && fit
        ? (_: unknown, transform: string) => `${fit}${transform && transform !== 'none' ? ` ${transform}` : ''}`
        : undefined;
}
