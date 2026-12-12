import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { getClientIp, solveLimiter } from "@/lib/ratelimit";

const ai = new GoogleGenAI({});

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const { success, remaining, limit } = await solveLimiter.limit(ip);

    if (!success) {
      return NextResponse.json(
        {
          error: "Daily limit reached (5/5 free solves used today).",
          limitReached: true,
          remaining: 0,
          limit,
        },
        { status: 429 }
      );
    }

    const { problem = "", imageBase64, imageMimeType } = await req.json();

    if (!problem.trim() && !imageBase64) {
      return NextResponse.json(
        { error: "Please enter a problem or upload an image." },
        { status: 400 }
      );
    }

    const parts: Array<
      | { text: string }
      | { inlineData: { data: string; mimeType: string } }
    > = [];

    if (imageBase64 && imageMimeType) {
      parts.push({
        inlineData: {
          data: imageBase64,
          mimeType: imageMimeType,
        },
      });
    }

    parts.push({
      text: problem.trim()
        ? `Solve this physics problem:\n${problem.trim()}`
        : "Transcribe and solve the physics problem shown in the uploaded image.",
    });

    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents: [{ role: "user", parts }],
      config: {
        systemInstruction: `You are PhysGPT, a rigorous physics solver.
Structure every solution cleanly:
1. **Given & Target**: List known quantities with SI units and identify what is being solved.
2. **Principles & Assumptions**: State governing physical laws and idealizations.
3. **Symbolic Derivation**: Derive equations symbolically before substituting numbers.
4. **Calculation & Verification**: Substitute values with units, verify dimensional consistency, and state the final result clearly.

Use $...$ for inline LaTeX and $$...$$ for display LaTeX.`,
      },
    });

    return NextResponse.json({
      solution: response.text ?? "",
      remaining,
      limit,
    });
  } catch (err) {
    console.error("Solve error:", err);
    return NextResponse.json({ error: "Failed to generate solution." }, { status: 500 });
  }
}