/*
 * PROJECT: VOID-CIRCUIT
 *
 * inputSync.ts - 入力状態の確定、武器切替ガード、リプレイ記録/再生の同期
 *
 * Copyright (c) 2026 あに。部長 / Ryo Miura
 * Licensed under the MIT License (see LICENSE file)
 * Note: Included assets are the property of their respective owners.
 */

import type { Game } from '../game.js';
import type { PlayerInputState } from '../game-types.js';

/** 入力確定とリプレイ同期を担当するサブシステム */
export class GameInputSync {
    private _game: Game;
    private _weaponSwitchCooldown: number = 0;
    private _currentInputState: PlayerInputState = {
        isFiring: false,
        isRightClick: false,
        isDoubleTap: false,
        isCanvasOutClick: false
    };

    constructor(game: Game) {
        this._game = game;
    }

    // --- Getter / Setter ---

    public get currentInputState(): PlayerInputState {
        return this._currentInputState;
    }

    // --- パブリックメソッド ---

    public reset(): void {
        this._weaponSwitchCooldown = 0;
        this._currentInputState = {
            isFiring: false,
            isRightClick: false,
            isDoubleTap: false,
            isCanvasOutClick: false
        };
    }

    public tickCooldown(): void {
        if (this._weaponSwitchCooldown > 0) {
            this._weaponSwitchCooldown--;
        }
    }

    /** 入力処理とプレイヤー更新。継続時は true、リプレイ終了時は false */
    public processInputAndPlayer(): boolean {
        const game = this._game;
        const isPlayback = game.replay && game.replay.mode === 'PLAYBACK';

        if (isPlayback) {
            const frameData = game.replay.getCurrentFrameData();
            if (!frameData && game.replay.log.length > 0) {
                game.endSession('REPLAY FINISHED');
                return false;
            }
            if (frameData && game.player) {
                game.player.x = frameData.x;
                game.player.y = frameData.y;
                this._currentInputState = {
                    isFiring: frameData.f === 1,
                    isRightClick: frameData.b === 1,
                    isDoubleTap: false,
                    isCanvasOutClick: false,
                    isWeaponSwitchTriggered: frameData.b === 1
                };
                game.player.update(game);
            }
            return true;
        }

        const input = game.sc.input;
        const isKeyFiring = input.isPressed('KeyZ') || input.isPressed('Space');
        const isFiring = isKeyFiring || input.isTouching;

        const isRightClick = input.getAndResetRightClick();
        const isDoubleTap = input.getAndResetDoubleTap();
        const isCanvasOutClick = typeof input.getAndResetCanvasOutClick === 'function'
            ? input.getAndResetCanvasOutClick()
            : false;

        const rawSwitchTriggered = isRightClick || isDoubleTap || isCanvasOutClick;
        const isWeaponSwitchTriggered = rawSwitchTriggered && (this._weaponSwitchCooldown === 0);

        if (isWeaponSwitchTriggered) {
            this._weaponSwitchCooldown = 12;
        }

        this._currentInputState = {
            isTouching: input.isTouching,
            touchX: input.touchX,
            touchY: input.touchY,
            isFiring,
            isRightClick,
            isDoubleTap,
            isCanvasOutClick,
            isWeaponSwitchTriggered
        };

        if (game.player) {
            game.player.update(game);
            if (game.replay && game.replay.mode === 'RECORD') {
                game.replay.recordFrame(game.player.x, game.player.y, isFiring, isWeaponSwitchTriggered);
            }
        }
        return true;
    }

    public updateInputMode(): void {
        const game = this._game;
        if (game.stats.inputMode === 'BOTH') return;

        const isKeyActive = (
            game.sc.input.isPressed('KeyZ') ||
            game.sc.input.isPressed('Space') ||
            game.sc.input.isPressed('ArrowUp')
        );
        if (game.stats.inputMode === 'KEYBOARD' && game.sc.input.isTouching) {
            game.stats.inputMode = 'BOTH';
        } else if (game.stats.inputMode === 'MOUSE' && isKeyActive) {
            game.stats.inputMode = 'BOTH';
        }
    }
}