/*
 * PROJECT: VOID-CIRCUIT
 *
 * game-types.ts - Game クラス周辺の設定定数および型定義
 *
 * Copyright (c) 2026 あに。部長 / Ryo Miura
 * Licensed under the MIT License (see LICENSE file)
 * Note: Included assets are the property of their respective owners.
 */

import type { DifficultyLevel, ExtendOption, LivesOption } from './config/config.js';

export interface DifficultyParam {
    fireRate: number;
    bulletSpeed: number;
    wayBonus: number;
}

export interface PlayerInputState {
    isTouching?: boolean;
    touchX?: number;
    touchY?: number;
    isFiring: boolean;
    isRightClick: boolean;
    isDoubleTap: boolean;
    isCanvasOutClick: boolean;
    isWeaponSwitchTriggered?: boolean;
}

export interface GameControllerLike {
    canvas: HTMLCanvasElement | null;
    assetBase: string;
    tag: string;
    highScore: number;
    input: {
        isTouching: boolean;
        touchX: number;
        touchY: number;
        isPressed(code: string): boolean;
        getAndResetRightClick(): boolean;
        getAndResetDoubleTap(): boolean;
        getAndResetCanvasOutClick?: () => boolean;
        clearTriggers(): void;
    };
    audio: {
        resetBGM(): void;
        playBGM(): void;
        fadeOutBGM(durationMs?: number): void;
        pauseBGM(): void;
        resumeBGM(): void;
        playExplosion(): void;
        playHitSound(): void;
        playPowerUp?(): void;
        playCriticalHit?: () => void;
    };
    config: {
        lives: LivesOption;
        difficulty: DifficultyLevel;
        extend: ExtendOption;
        isInvincibleCheat: boolean;
    };
    showStartScreen(msg: string, isNew: boolean): void;
    startIdleTimer(): void;
}

export const GAME_CONFIG = {
    WIDTH: 320,
    HEIGHT: 480,
    UI_HEADER_HEIGHT: 40,
    PLAYER_SPAWN_Y_OFFSET: 80,
    PLAYER_SPAWN_WAIT_TIME: 90,
    PLAYER_SPAWN_INVINCIBLE_TIME: 180,
    FPS: 60,
    DIFFICULTY_PARAMS: {
        'EASY': { fireRate: 0.7, bulletSpeed: 0.75, wayBonus: -1 },
        'NORMAL': { fireRate: 1.0, bulletSpeed: 0.9, wayBonus: 0 },
        'HARD': { fireRate: 1.3, bulletSpeed: 1.0, wayBonus: 1 },
        'VERY HARD': { fireRate: 1.6, bulletSpeed: 1.1, wayBonus: 2 }
    } as Record<DifficultyLevel, DifficultyParam>
} as const;