import * as React from "react";
import { useState } from "react";
import { useGetMe, useArenaRegister, getGetMeQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Upload, Crosshair } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import arenaHero from "@/assets/arena-hero.jpg";

async function compressImage(file: File, maxSize: number = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxSize) {
            height *= maxSize / width;
            width = maxSize;
          }
        } else {
          if (height > maxSize) {
            width *= maxSize / height;
            height = maxSize;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject('No canvas context');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = e.target?.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function RegistrationGuard({ children }: { children: React.ReactNode }) {
  const { data: me, isLoading } = useGetMe();
  const registerMutation = useArenaRegister();
  const queryClient = useQueryClient();

  const [gameId, setGameId] = useState("");
  const [nickname, setNickname] = useState("");
  const [avatar, setAvatar] = useState<string | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isLoading) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
      </div>
    );
  }

  // If already registered or somehow no me object yet (handled by auth layer ideally)
  if (!me || me.registered) {
    return <>{children}</>;
  }

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCompressing(true);
    try {
      const dataUrl = await compressImage(file, 256);
      setAvatar(dataUrl);
    } catch (err) {
      console.error(err);
      setError("Ошибка обработки изображения");
    } finally {
      setIsCompressing(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!gameId || !nickname) return;

    registerMutation.mutate(
      { data: { gameId, nickname, avatar: avatar || undefined } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
        },
        onError: (err: any) => {
          setError(err?.error || "Ошибка регистрации");
        }
      }
    );
  };

  return (
    <div className="mx-auto w-full max-w-md px-4 py-12 flex flex-col items-center justify-center min-h-[100dvh]">
      <Card className="w-full overflow-hidden rounded-3xl border-none shadow-xl shadow-primary/5">
        <div className="relative h-32 w-full bg-primary/10">
          <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${arenaHero})` }} />
          <div className="absolute inset-0 bg-gradient-to-t from-card to-transparent" />
          <div className="absolute bottom-4 left-0 right-0 flex justify-center">
            <div className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-card text-primary shadow-sm border border-border/50">
              <Crosshair className="h-8 w-8" />
            </div>
          </div>
        </div>

        <div className="p-6 space-y-6">
          <div className="text-center space-y-2">
            <h1 className="text-2xl font-display font-bold">Регистрация Бойца</h1>
            <p className="text-muted-foreground text-sm max-w-[250px] mx-auto">
              Введите ваши данные из Standoff 2 для участия в турнирах.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
          <div className="flex flex-col items-center gap-3">
            <label className="relative flex h-24 w-24 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-primary/30 bg-primary/5 hover:bg-primary/10 transition-colors overflow-hidden">
              {avatar ? (
                <img src={avatar} alt="Avatar" className="h-full w-full object-cover" />
              ) : (
                <>
                  {isCompressing ? <Loader2 className="h-6 w-6 animate-spin text-primary" /> : <Upload className="h-6 w-6 text-primary" />}
                  <span className="mt-1 text-[10px] font-bold uppercase text-primary">Аватар</span>
                </>
              )}
              <input type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} disabled={isCompressing} />
            </label>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground pl-1">Игровой ID (только цифры)</label>
            <Input
              type="text"
              required
              pattern="\d+"
              value={gameId}
              onChange={e => setGameId(e.target.value)}
              placeholder="12345678"
              className="rounded-xl font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground pl-1">Никнейм в игре</label>
            <Input
              type="text"
              required
              value={nickname}
              onChange={e => setNickname(e.target.value)}
              placeholder="PRO_PLAYER"
              className="rounded-xl"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive font-medium border border-destructive/20">
              {error}
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            disabled={registerMutation.isPending || isCompressing || !gameId || !nickname}
            className="w-full rounded-2xl font-bold h-12"
          >
            {registerMutation.isPending ? <Loader2 className="h-5 w-5 animate-spin mr-2" /> : null}
            Войти на Арену
          </Button>
          </form>
        </div>
      </Card>
    </div>
  );
}