/*
 * PROJECT: VOID-CIRCUIT
 *
 * sessionLifecycle.ts - ステージ状態、ボス/クリア/リスポーンタイマー、セッション終了管理
 *
 * Copyright (c) 2026 あに。部長 / Ryo Miura
 * Licensed under the MIT License (see LICENSE file)
 * Note: Included assets are the property of their respective owners.
 */

import type { Game } from '../game.js';
import { GAME_CONFIG } from '../game-types.js';
import { ReplayStorage } from './replayStorage.js';
import { Enemy } from '../entities/enemy.js';
import type { Entity } from '../entities/base.js';

/** ステージ進行とセッション終了を統括するサブシステム */
export class GameSessionLifecycle {
    private _game: Game;

    public isBossActive: boolean = false;
    public isCleared: boolean = false;
    public isEnding: boolean = false;
    public bossStartTime: number = 0;
    private _postBossTimer: number = 0;
    private _clearTimer: number = 0;
    private _gameOverTimer: number = 0;
    private _respawnTimer: number = 0;

    constructor(game: Game) {
        this._game = game;
    }

    // --- パブリックメソッド ---

    public resetSessionTimers(): void {
        this.isEnding = false;
        this._gameOverTimer = 0;
        this._respawnTimer = 0;
    }

    public resetStageTimers(): void {
        this.isBossActive = false;
        this.isCleared = false;
        this._postBossTimer = 0;
        this._clearTimer = 0;
    }

    public async initStage(stageNum: number): Promise<boolean> {
        const game = this._game;
        game.ui.resetStageUIState();
        game.currentStageNum = stageNum;
        this.resetStageTimers();

        try {
            const success = await game.scenario.loadStageResources(
                stageNum,
                game.assets,
                game.sc.audio as unknown as Parameters<typeof game.scenario.loadStageResources>[2],
                game.sc.assetBase
            );

            if (!success) {
                const errorReason = game.scenario.lastError || 'Unknown asset loss.';
                this.endSession(`LOAD ERROR: ${errorReason}`);
                return false;
            }

            const diffParam = GAME_CONFIG.DIFFICULTY_PARAMS[game.sc.config.difficulty]
                || GAME_CONFIG.DIFFICULTY_PARAMS['NORMAL'];
            game.scenario.setDifficulty(diffParam);
            game.background.setup(stageNum);
            game.sc.audio.playBGM();
            console.log(`Stage ${stageNum} "${game.scenario.stageName}" Started.`);
            return true;
        } catch (error: unknown) {
            console.error(error);
            const message = error instanceof Error ? error.message : String(error);
            this.endSession(`LOAD CRASH: ${message}`);
            return false;
        }
    }

    public async goToNextStage(): Promise<void> {
        const game = this._game;
        game.currentStageNum++;
        this._clearTimer = 0;
        game.frame = 0;

        // 前ステージのKV・クリア状態を先に落とす
        this.resetStageTimers();
        game.scenario.reset();

        // ロード待ち中の残像を消す
        game.ui.resetStageUIState();
        (game as unknown as { clearCanvas?: () => void }).clearCanvas?.();

        await this.initStage(game.currentStageNum);
    }

    public checkClearCondition(): void {
        const game = this._game;
        if (game.frame < 180) return;

        const hasEnemies = game.entities.some((e: Entity) => e instanceof Enemy);
        const isEnemyAllKilled = game.scenario.isFinished && !hasEnemies;

        if (isEnemyAllKilled && !this.isCleared) {
            this._postBossTimer++;
            const isEffectsFinished = game.entities.length === 0;
            const isTimeout = this._postBossTimer >= 150;

            if (isEffectsFinished || isTimeout) {
                this.isCleared = true;
                this._clearTimer = 0;
                game.sc.audio.fadeOutBGM(3000);
                console.log(`[System] All effects finished at frame ${this._postBossTimer}. Stage Cleared.`);
            }
        }

        if (this.isCleared) {
            this._clearTimer++;
            if (this._clearTimer === 180) {
                if (game.currentStageNum < 7) {
                    void this.goToNextStage();
                } else {
                    this.isEnding = true;
                }
            }
        }
    }

    public updateRespawnOrGameOver(): void {
        const game = this._game;
        if (!game.player || game.player.alive) return;

        if (game.lives > 0) {
            this._respawnTimer++;
            if (this._respawnTimer > GAME_CONFIG.PLAYER_SPAWN_WAIT_TIME) {
                game.respawnPlayer();
                this._respawnTimer = 0;
            }
            return;
        }

        this._gameOverTimer++;
        if (this._gameOverTimer > 180) {
            this.endSession('GAME OVER');
        }
    }

    public endSession(msg: string = 'GAME OVER'): void {
        const game = this._game;
        if (!game.isRunning && this._gameOverTimer > 182) return;
        game.isRunning = false;

        game.detachEvents();

        const shouldSaveReplay = (msg === 'GAME OVER' || msg === 'ALL STAGES CLEARED!');
        if (shouldSaveReplay && game.replay && game.replay.mode === 'RECORD') {
            const replayData = game.replay.exportReplay();
            if (replayData && replayData.log && replayData.log.length > 0) {
                const savedId = ReplayStorage.save({
                    seed: replayData.seed,
                    log: replayData.log,
                    score: game.score,
                    stage: game.currentStageNum
                });
                console.log(`[Game] ✅ リプレイを保存しました (ID: ${savedId})`);
            } else {
                console.warn(`[Game] ⚠️ リプレイログが空のため保存スキップ`);
            }
        }

        if (window.Analytics) {
            window.Analytics.logLevelEnd(game.missionConfig, game.stats, game.score);
            window.Analytics.logPostScore(game.score, String(game.currentStageNum));
        }

        const isNew = game.score > game.sc.highScore && game.score > 0;
        if (isNew) {
            game.sc.highScore = game.score;
            if (window.Analytics) {
                window.Analytics.logAchievement('HI_SCORE_BREAK');
            }
        }

        game.ui.teardownStageUIState();
        game.sc.showStartScreen(msg, isNew);
        game.sc.startIdleTimer();
    }
}