import { describe, expect, it } from "vitest";
import type { Request, Response } from "express";
import { z } from "zod";
import { validateBody, validateParams, validateQuery } from "../../services/middleware-service";

const paramsSchema = z.object({
    reservationId: z.coerce.number().int().positive(),
});

const bodySchema = z.object({
    name: z.string().trim().min(1),
    requirements: z.array(z.object({ details: z.string().trim().min(1) })).default([]),
});

const querySchema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    limit: z.coerce.number().int().positive().default(20),
});

/** A fake request with the given body, query or params, and a fake response that records what is sent. */
function makeContext(request: { body?: unknown; query?: unknown; params?: unknown }) {
    const req = { ...request } as unknown as Request;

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

/** The ErrorDTO of a 400 whose message is "<path>: <zod message>" for the given path. */
const badRequestAt = (path: string) => ({
    code: 400,
    name: "BadRequestError",
    message: expect.stringMatching(new RegExp(`^${path.replace(/\./g, "\\.")}: .+`)),
});

describe("validateParams", () => {
    it("stores parsed data, preserves raw params and continues to the handler", () => {
        const { req, rawRes, next, reached } = makeContext({ params: { reservationId: "42" } });
        const rawParams = req.params;

        validateParams(paramsSchema)(req, rawRes, next);

        expect(req.parsedParams).toEqual({ reservationId: 42 });

        expect(req.params).toBe(rawParams);
        expect(req.params).toEqual({ reservationId: "42" });

        expect(reached.next).toBe(true);
    });

    it("answers 400 without reaching the handler when validation fails", () => {
        const { req, res, rawRes, next, reached } = makeContext({ params: { reservationId: "invalid" } });

        validateParams(paramsSchema)(req, rawRes, next);

        expect(res.statusCode).toBe(400);
        expect(res.body).toEqual(badRequestAt("reservationId"));

        expect(req.parsedParams).toBeUndefined();
        expect(reached.next).toBe(false);
    });
});

describe("validateBody", () => {
    it("replaces the body with the parsed data and continues to the handler", () => {
        const { req, rawRes, next, reached } = makeContext({ body: { name: "  Mario Rossi  " } });

        validateBody(bodySchema)(req, rawRes, next);

        // Trimmed and with the default applied: the handler sees the parsed body, not the raw one
        expect(req.body).toEqual({ name: "Mario Rossi", requirements: [] });
        expect(reached.next).toBe(true);
    });

    it("answers 400 naming the field, leaves the body as sent and does not reach the handler", () => {
        const body = { name: " " };
        const { req, res, rawRes, next, reached } = makeContext({ body });

        validateBody(bodySchema)(req, rawRes, next);

        expect(res.statusCode).toBe(400);
        expect(res.body).toEqual(badRequestAt("name"));
        expect(req.body).toBe(body);
        expect(req.body).toEqual({ name: " " });
        expect(reached.next).toBe(false);
    });

    it("names a nested field by its dotted path", () => {
        const { res, req, rawRes, next, reached } = makeContext({
            body: { name: "Mario Rossi", requirements: [{ details: "Vegan" }, { details: " " }] },
        });

        validateBody(bodySchema)(req, rawRes, next);

        expect(res.statusCode).toBe(400);
        expect(res.body).toEqual(badRequestAt("requirements.1.details"));
        expect(reached.next).toBe(false);
    });

    it("reports only the first invalid field", () => {
        const { res, req, rawRes, next } = makeContext({ body: { name: "", requirements: [{ details: "" }] } });

        validateBody(bodySchema)(req, rawRes, next);

        expect(res.body).toEqual(badRequestAt("name"));
        expect(res.body).not.toEqual(expect.objectContaining({ message: expect.stringContaining("requirements") }));
    });
});

describe("validateQuery", () => {
    it("stores the parsed query, keeps the raw query and continues to the handler", () => {
        const query = { date: "2026-12-09", limit: "5" };
        const { req, rawRes, next, reached } = makeContext({ query });

        validateQuery(querySchema)(req, rawRes, next);

        expect(req.parsedQuery).toEqual({ date: "2026-12-09", limit: 5 });
        expect(req.query).toBe(query);
        expect(req.query).toEqual({ date: "2026-12-09", limit: "5" });
        expect(reached.next).toBe(true);
    });

    it("applies the defaults of the schema to a parameter that is not sent", () => {
        const { req, rawRes, next } = makeContext({ query: { date: "2026-12-09" } });

        validateQuery(querySchema)(req, rawRes, next);

        expect(req.parsedQuery).toEqual({ date: "2026-12-09", limit: 20 });
    });

    it("answers 400 naming the parameter without reaching the handler", () => {
        const { req, res, rawRes, next, reached } = makeContext({ query: { date: "2026-12-09", limit: "0" } });

        validateQuery(querySchema)(req, rawRes, next);

        expect(res.statusCode).toBe(400);
        expect(res.body).toEqual(badRequestAt("limit"));
        expect(req.parsedQuery).toBeUndefined();
        expect(reached.next).toBe(false);
    });
});
