import { describe, expect, it } from "vitest";
import type { Request, Response } from "express";
import { z } from "zod";
import { validateParams } from "../../services/middleware-service";

const schema = z.object({
    reservationId: z.coerce.number().int().positive(),
});

function makeContext(reservationId: string) {
    const req = {
        params: { reservationId },
    } as unknown as Request;

    // Plain fake: the middleware's output is what it writes to res and whether it reaches next
    const res = {
        statusCode: undefined as number | undefined,
        body: undefined as unknown,
        status(code: number) { this.statusCode = code; return this; },
        json(body: unknown) { this.body = body; return this; },
    };
    const reached = { next: false };
    const next = () => { reached.next = true; };

    return { req, res, rawRes: res as unknown as Response, next, reached };
}

describe("validateParams", () => {
    it("stores parsed data, preserves raw params and continues to the handler", () => {
        const { req, res, rawRes, next, reached } = makeContext("42");
        const rawParams = req.params;

        validateParams(schema)(req, rawRes, next);

        expect(req.parsedParams).toEqual({ reservationId: 42 });

        expect(req.params).toBe(rawParams);
        expect(req.params).toEqual({ reservationId: "42" });

        expect(reached.next).toBe(true);
        expect(res.statusCode).toBeUndefined();
        expect(res.body).toBeUndefined();
    });

    it("answers 400 without reaching the handler when validation fails", () => {
        const { req, res, rawRes, next, reached } = makeContext("invalid");

        validateParams(schema)(req, rawRes, next);

        expect(res.statusCode).toBe(400);
        expect(res.body).toEqual(
            expect.objectContaining({
                code: 400,
                name: "BadRequestError",
                message: expect.stringContaining("reservationId"),
            })
        );

        expect(req.parsedParams).toBeUndefined();
        expect(reached.next).toBe(false);
    });
});