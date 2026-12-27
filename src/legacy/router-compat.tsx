import { useCallback, useEffect, useMemo } from "react";
import {
  Link as TanStackLink,
  useNavigate as useTanStackNavigate,
  useRouterState,
} from "@tanstack/react-router";
import type { AnchorHTMLAttributes, ReactNode } from "react";

type Target = { to: string; params?: Record<string, string>; search?: Record<string, string> };
type NavigateOptions = { replace?: boolean };
type ClassNameState = { isActive: boolean; isPending: boolean };
type CompatClassName = string | ((state: ClassNameState) => string | undefined);

function resolveTarget(value: string): Target {
  const url = new URL(value, "https://our-little-space.invalid");
  let to = url.pathname || "/";
  const target: Target = { to };

  if (to === "/") {
    to = "/dashboard";
    target.to = to;
  } else if (to.startsWith("/memories/albums/")) {
    const id = decodeURIComponent(to.split("/")[3] ?? "");
    target.to = "/memories/albums/$id";
    target.params = { id };
  }

  const search = Object.fromEntries(url.searchParams.entries());
  if (Object.keys(search).length > 0) target.search = search;
  return target;
}

function TanStackTarget({ destination, children, ...props }: {
  destination: Target;
  children?: ReactNode;
} & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "target">) {
  return (
    <TanStackLink
      to={destination.to as never}
      {...(destination.params ? { params: destination.params as never } : {})}
      {...(destination.search ? { search: destination.search as never } : {})}
      {...props}
    >
      {children}
    </TanStackLink>
  );
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "target" | "className" | "children"> & {
  to: string;
  className?: CompatClassName;
  children?: ReactNode;
};

export function Link({ to, className, ...props }: LinkProps) {
  const destination = resolveTarget(to);
  return <TanStackTarget destination={destination} className={typeof className === "string" ? className : undefined} {...props} />;
}

type NavLinkProps = Omit<LinkProps, "children"> & {
  end?: boolean | undefined;
  children?: ReactNode | ((state: ClassNameState) => ReactNode);
};

export function NavLink({ to, end, className, children, ...props }: NavLinkProps) {
  const currentPath = useRouterState({ select: (state) => state.location.pathname });
  const destination = resolveTarget(to);
  const active = end
    ? currentPath === destination.to
    : destination.to === "/"
      ? currentPath === "/"
      : currentPath === destination.to || currentPath.startsWith(`${destination.to}/`);
  const resolvedClass = typeof className === "function" ? className({ isActive: active, isPending: false }) : className;
  const resolvedChildren = typeof children === "function" ? children({ isActive: active, isPending: false }) : children;
  return <TanStackTarget destination={destination} className={resolvedClass} {...props}>{resolvedChildren}</TanStackTarget>;
}

export function useNavigate() {
  const navigate = useTanStackNavigate();
  return useCallback((to: string, options: NavigateOptions = {}) => {
    const target = resolveTarget(to);
    void navigate({
      to: target.to as never,
      ...(target.params ? { params: target.params as never } : {}),
      ...(target.search ? { search: target.search as never } : {}),
      ...(options.replace !== undefined ? { replace: options.replace } : {}),
    } as never);
  }, [navigate]);
}

export function useLocation() {
  const location = useRouterState({ select: (state) => state.location });
  const search = useMemo(() => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(location.search)) {
      if (typeof value === "string") params.set(key, value);
    }
    const query = params.toString();
    return query ? `?${query}` : "";
  }, [location.search]);
  return { ...location, search };
}

export function useParams<T extends Record<string, unknown> = Record<string, unknown>>(): T {
  const params = useRouterState({ select: (state) => state.matches.at(-1)?.params ?? {} });
  return params as T;
}

type SetSearchParams = (next: URLSearchParams | ((current: URLSearchParams) => URLSearchParams), options?: NavigateOptions) => void;

export function useSearchParams(): [URLSearchParams, SetSearchParams] {
  const location = useRouterState({ select: (state) => state.location });
  const navigate = useNavigate();
  const params = useMemo(() => {
    const result = new URLSearchParams();
    for (const [key, value] of Object.entries(location.search)) {
      if (typeof value === "string") result.set(key, value);
    }
    return result;
  }, [location.search]);

  const setSearchParams = useCallback<SetSearchParams>((next, options) => {
    const updated = typeof next === "function" ? next(new URLSearchParams(params)) : next;
    const query = updated.toString();
    navigate(`${location.pathname}${query ? `?${query}` : ""}`, options);
  }, [location.pathname, navigate, params]);

  return [params, setSearchParams];
}

export function Navigate({ to, replace }: { to: string; replace?: boolean }) {
  const navigate = useNavigate();
  useEffect(() => {
    navigate(to, replace === undefined ? {} : { replace });
  }, [navigate, replace, to]);
  return null;
}