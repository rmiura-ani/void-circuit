/*
 * PROJECT: VOID-CIRCUIT
 *
 * systems/uiEffects.ts
 *
 * Copyright (c) 2026 あに。部長 / Ryo Miura
 * Licensed under the MIT License (see LICENSE file)
 * Note: Included assets are the property of their respective owners.
 */
const warningTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

export function flashWarningEffect(
    target: HTMLElement | null | undefined,
    className: string = 'is-warning-flash',
    durationMs: number = 150
): void {
    if (!target) return;

    const prevTimer = warningTimers.get(target);
    if (prevTimer) clearTimeout(prevTimer);

    target.classList.remove(className);
    // 連続発火時にアニメーションを最初からやり直すためのリフロー
    void target.offsetWidth;
    target.classList.add(className);

    const timer = setTimeout(() => {
        target.classList.remove(className);
        warningTimers.delete(target);
    }, durationMs);

    warningTimers.set(target, timer);
}