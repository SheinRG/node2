"""Run the agent from the terminal.

    python cli.py "Plan a 3-day trip to Jaipur for 2 people under Rs 25000. We love food and history."
    python cli.py "..." --inject-failure weather_down
"""

import argparse
import asyncio
import sys

from rich.console import Console
from rich.table import Table

from agent import RUNS_DIR, Agent

console = Console()

STYLES = {
    "run_started": "bold cyan", "phase": "bold magenta", "parsed": "cyan", "plan": "bold white",
    "step_start": "blue", "step_result": "green", "recovery": "bold yellow", "fault_injected": "bold red",
    "llm_repair": "yellow", "rate_limited": "yellow", "limit_reached": "yellow", "draft": "cyan",
    "budget_check": "bold green", "over_budget": "bold red", "revised": "bold yellow",
    "needs_clarification": "bold yellow", "error": "bold red", "final": "bold green",
    "llm_call": "dim", "model_switch": "bold yellow",
}


def print_event(event: dict) -> None:
    """Pretty-print one agent event. Also used by the API server to log events."""
    kind, msg, data = event["type"], event["message"], event["data"]
    style = STYLES.get(kind, "white")
    if kind == "step_result" and not data.get("ok"):
        style = "bold red"
    time = event["timestamp"][11:19]

    if kind == "phase":
        console.rule(f"[{style}]{msg}")
        return
    if kind == "final":
        console.print(f"[dim]{time}[/] [{style}]FINAL[/] {msg}")
        return
    console.print(f"[dim]{time}[/] [{style}]{kind:<14}[/] {msg}", highlight=False)

    if kind == "plan":
        for s in data["steps"]:
            console.print(f"      [bold]{s['id']}.[/] {s['tool']}({s['args']})  [dim]{s['why']}[/]", highlight=False)
        console.print("      [dim]then: draft itinerary -> calculate_budget -> revise if over budget[/]")
    elif kind == "revised":
        for c in data["changes"]:
            console.print(f"      [red]- {c['before']}[/]\n      [green]+ {c['after']}[/]  [dim]{c['reason']}[/]",
                          highlight=False)
    elif kind == "llm_repair":
        console.print(f"      [dim]{data['error'][:200]}[/]", highlight=False)


def print_itinerary(result: dict) -> None:
    if result["status"] != "complete":
        return
    t, b = result["trip"], result["budget"]
    console.print(f"\n[bold]{t['city']}, {t['country']}[/]: {result['summary']}\n")
    for day in result["days"]:
        w = day["weather"]
        weather = f"{w['min']}-{w['max']} C, rain {w['rain_chance']}%" if w["max"] is not None else "weather unknown"
        table = Table(title=f"Day {day['day']}: {day['theme']} ({weather})", title_justify="left", expand=True)
        table.add_column("Time", width=6)
        table.add_column("Activity")
        table.add_column("Cost", justify="right", width=9)
        table.add_column("Why", style="dim")
        for a in day["activities"]:
            table.add_row(a["time"], a["name"], f"{a['cost']:,.0f}", a["why"])
        table.add_row("", "[bold]Day total", f"[bold]{day['day_total']:,.0f}", "")
        console.print(table)

    for c in result["trip_costs"]:
        console.print(f"  {c['label']}: {c['cost']:,.0f} {b['currency']}")
    color = "green" if b["within_budget"] else "red"
    console.print(f"\n[bold {color}]Total {b['total']:,.0f} / {b['limit']:,.0f} {b['currency']}[/]  {b['by_category']}")
    for label in ("issues", "assumptions"):
        if result[label]:
            console.print(f"\n[bold]{label.title()}:[/]")
            for line in result[label]:
                console.print(f"  - {line}", highlight=False)
    s = result["stats"]
    console.print(f"\n[dim]{s['tool_calls']} tool calls, {s['llm_calls']} LLM calls ({s['tokens']:,} tokens), "
                  f"{s['recoveries']} recoveries, {s['json_repairs']} JSON repairs, {s['revisions']} revisions, "
                  f"{s['duration_s']}s, models: {', '.join(s['models'])}[/]")


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")  # so the rupee sign prints on Windows
    parser = argparse.ArgumentParser(description="TripPilot: budget travel planner agent")
    parser.add_argument("goal", help="Your trip goal in plain English")
    parser.add_argument("--inject-failure", choices=["weather_down", "bad_json"], default=None,
                        help="Deliberately break something to show the agent recovering")
    args = parser.parse_args()

    agent = Agent(args.goal, inject_failure=args.inject_failure, listener=print_event)
    result = asyncio.run(agent.run())
    print_itinerary(result)
    console.print(f"\n[dim]Full run log saved to {RUNS_DIR / (agent.run_id + '.json')}[/]")


if __name__ == "__main__":
    main()
