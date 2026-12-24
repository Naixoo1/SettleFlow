import { NextResponse } from "next/server";

export async function GET() {
  const headerOnly = "date,sender_name,description,amount,reference\n";
  return new NextResponse(headerOnly, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="bank_mutation_template.csv"',
    },
  });
}
