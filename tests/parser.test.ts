import { describe, expect, it } from "vitest";
import { parseSource } from "../src/parser.js";

describe("parseSource", () => {
  it("extracts TypeScript symbols and imports", () => {
    const code = `
import { z } from "zod";
import { helper } from "./helper.js";

export interface UserConfig {
  name: string;
}

export type Role = "admin" | "member";

export enum Status {
  Active,
  Paused,
}

export class UserService {
  getName() {
    return "ok";
  }
}

export async function loadUser(id: string): Promise<string> {
  return id;
}

export const formatTag = (tag: string) => tag.trim();
export const DEFAULT_ROLE = "member";
`;
    const result = parseSource(code, "typescript");
    const names = result.symbols.map((s) => `${s.kind}:${s.name}`);

    expect(names).toContain("interface:UserConfig");
    expect(names).toContain("type:Role");
    expect(names).toContain("enum:Status");
    expect(names).toContain("class:UserService");
    expect(names).toContain("function:loadUser");
    expect(names).toContain("function:formatTag");
    expect(names).toContain("const:DEFAULT_ROLE");
    expect(result.imports).toHaveLength(2);
    expect(result.imports[1]?.isRelative).toBe(true);
  });

  it("extracts Python classes, methods, functions, and imports", () => {
    const code = `
import os
from .utils import clean

class DataRunner:
    def run(self):
        return True

def _internal():
    pass

async def process_batch(items):
    return items
`;
    const result = parseSource(code, "python");
    expect(result.imports).toHaveLength(2);
    expect(result.imports[1]?.isRelative).toBe(true);
    expect(result.symbols.map((s) => `${s.kind}:${s.name}`)).toEqual([
      "class:DataRunner",
      "method:run",
      "function:_internal",
      "function:process_batch",
    ]);
    expect(result.symbols.find((s) => s.name === "_internal")?.exported).toBe(false);
  });

  it("extracts Go structs, interfaces, functions, methods, and imports", () => {
    const code = `
package main

import (
  "fmt"
  "net/http"
)

type Server struct {
  Addr string
}

type Handler interface {
  Handle()
}

func NewServer() *Server {
  return &Server{}
}

func (s *Server) Start() error {
  return http.ListenAndServe(s.Addr, nil)
}
`;
    const result = parseSource(code, "go");
    expect(result.imports).toHaveLength(2);
    expect(result.symbols.map((s) => `${s.kind}:${s.name}`)).toEqual([
      "struct:Server",
      "interface:Handler",
      "function:NewServer",
      "method:Start",
    ]);
  });

  it("extracts Rust structs, enums, traits, functions, and uses", () => {
    const code = `
use std::io;
pub use self::core::Engine;

pub struct Config {
  port: u16,
}

pub enum Mode {
  Fast,
}

pub trait Runner {
  fn execute(&self);
}

pub async fn start_server() {}
`;
    const result = parseSource(code, "rust");
    expect(result.imports).toHaveLength(2);
    expect(result.symbols.map((s) => `${s.kind}:${s.name}`)).toEqual([
      "struct:Config",
      "enum:Mode",
      "interface:Runner",
      "function:execute",
      "function:start_server",
    ]);
  });

  it("extracts Java classes, interfaces, methods, and imports", () => {
    const code = `
import java.util.List;

public class OrderService {
  public List<String> listOrders() {
    return List.of();
  }
}

public interface PaymentGateway {
  void charge();
}
`;
    const result = parseSource(code, "java");
    expect(result.imports).toHaveLength(1);
    expect(result.symbols.map((s) => `${s.kind}:${s.name}`)).toEqual([
      "class:OrderService",
      "method:listOrders",
      "interface:PaymentGateway",
    ]);
  });

  it("returns empty output for unsupported formats", () => {
    expect(parseSource("hello world", "text")).toEqual({
      symbols: [],
      imports: [],
    });
  });
});
