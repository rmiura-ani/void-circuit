/*
 * PROJECT: VOID-CIRCUIT
 *
 * game-events.ts - ブラウザイベント購読、自動ポーズ、緊急脱出制御
 *
 * Copyright (c) 2026 あに。部長 / Ryo Miura
 * Licensed under the MIT License (see LICENSE file)
 * Note: Included assets are the property of their respective owners.
 */

import type { Game } from './game.js';
import { flashWarningEffect } from './systems/uiEffects.js';

/** 外部イベントと緊急脱出を管理するコントローラ */
export class GameEventController {
    private _game: Game;
    private _abortController: AbortController | null = null;
    private _escCount: number = 0;
    private _escTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(game: Game) {
        this._game = game;
    }

    // --- パブリックメソッド ---

    public resetEscapeState(): void {
        this._escCount = 0;
        if (this._escTimer) {
            clearTimeout(this._escTimer);
            this._escTimer = null;
        }
    }

    public attach(): void {
        this.detach();
        this._abortController = new AbortController();
        const { signal } = this._abortController;
        const game = this._game;

        window.addEventListener('keydown', (e: KeyboardEvent) => this.handleKeyDown(e), { signal });

        if (game.replay.mode === 'RECORD') {
            const triggerAutoPause = (): void => {
                const isGameOver = (!game.player.alive && game.lives <= 0);
                if (game.isRunning && !isGameOver && !game.isPaused) {
                    game.isPaused = true;
                    game.sc.audio.pauseBGM();
                }
            };

            document.addEventListener('visibilitychange', () => {
                if (document.hidden) triggerAutoPause();
            }, { signal });

            window.addEventListener('blur', triggerAutoPause, { signal });
        }

        const resumeGame = (e: PointerEvent): void => {
            if (game.isRunning && game.isPaused) {
                e.preventDefault();
                e.stopPropagation();
                game.isPaused = false;
                game.sc.audio.resumeBGM();
            }
        };

        game.canvas.addEventListener('pointerdown', resumeGame, { signal });
    }

    public detach(): void {
        if (this._abortController) {
            this._abortController.abort();
            this._abortController = null;
        }
    }

    public handleKeyDown(e: KeyboardEvent): void {
        if (!this._game.isRunning) return;
        if (e.key === 'Escape') this.handleEmergencyEscape();
    }

    public handleEmergencyEscape(): void {
        if (this._escTimer) clearTimeout(this._escTimer);

        this._escCount++;
        flashWarningEffect(this._game.ui.dom.gameContainer);

        if (this._escCount >= 2) {
            this.resetEscapeState();
            const game = this._game;
            game.lives = 0;
            if (game.player.alive) game.onPlayerMiss();
            game.sc.audio.fadeOutBGM(1000);
            game.session.endSession('EMERGENCY EXIT');
            return;
        }

        this._escTimer = setTimeout(() => {
            this._escCount = 0;
            this._escTimer = null;
        }, 1000);
    }
}