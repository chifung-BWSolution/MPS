import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const STEPS: { title: string; body: string; image: string; click: string }[] = [
  {
    title: '新增表格',
    body: '按右上角「新增表格」。要改現有表，就按該行右邊的「設定」。要照現有表再開一份，按「複製」。未收過回覆的表，可以按「刪除」整張拿走。',
    image: '/images/form-tutorial/01-list.png',
    click: '紅框 1 按「新增表格」。紅框 2 按「設定」打開現有表。同一行還有「複製」；未收過表的會多一個「刪除」。',
  },
  {
    title: '複製表格',
    body: '按「複製」後會開 popup，揀要帶走的內容：欄位、表格設定、通知與回覆、Asana、發佈連結。最少揀一項，再按「確認複製」。系統會開一份新表，名稱係「原名 副本」，預設停用。改完要按「儲存」先會生效。複製連結時，網站和網址前半會保留，後面 4 位編號會重新產生。',
    image: '/images/form-tutorial/01-list.png',
    click: '按該行「複製」，在 popup 剔要複製的項目，再按「確認複製」。',
  },
  {
    title: '加欄位',
    body: '打開「欄位」。上面一排是欄位類型，按一下會加在最後，也可以拖到中間指定位置。拖左邊把手改次序。頂部先寫表格名稱，右邊保持「啟用」。',
    image: '/images/form-tutorial/02-fields.png',
    click: '紅框 1 寫名稱。紅框 2 保持「啟用」。紅框 4 按「欄位」。紅框 5 按類型加入。',
  },
  {
    title: '揀類型',
    body: '分段標題用來分組，提示文字會顯示在標題下面。單行文字、多行文字、電郵、電話是客人自己填。單選只可以揀一項。多選可以揀多項，系統會自動寫「可選多於一項」，不要打進欄位名稱。檔案上傳用來收流程表或平面圖。',
    image: '/images/form-tutorial/02-fields.png',
    click: '按上面一排類型，例如「單行文字」、「單選」、「多選」。',
  },
  {
    title: '寫選項',
    body: '按欄位右邊箭嘴展開。單選、多選、下拉選單都要有選項，一行一個。要客人一定填，就剔「必填」。',
    image: '/images/form-tutorial/03-options.png',
    click: '紅框 1 按箭嘴展開。紅框 2 剔「必填」。紅框 3 揀類型。紅框 4 選項一行一個。',
  },
  {
    title: '表格設定',
    body: '「表格設定」揀分類 BW、FC 或 WP，寫表格說明，語言用繁體中文。可以改送出按鈕文字，以及送出後顯示的成功訊息。',
    image: '/images/form-tutorial/04-settings.png',
    click: '紅框 1 按「表格設定」。紅框 2 揀分類。紅框 3 寫說明。',
  },
  {
    title: '通知與回覆',
    body: '「通知與回覆」開啟新回覆通知，收件人電郵一行一個。要自動回覆客人，欄位裡要先有電郵欄位，再揀那個欄位做收件人。',
    image: '/images/form-tutorial/05-notify.png',
    click: '紅框 1 按「通知與回覆」。紅框 2 啟用通知。紅框 3 收件人一行一個。紅框 4 啟用自動回覆。',
  },
  {
    title: 'Asana',
    body: '要每份回覆自動開一條 task，就在「Asana」啟用，並揀專案和負責人。不需要就可以不開。',
    image: '/images/form-tutorial/06-asana.png',
    click: '紅框 1 按「Asana」。紅框 2 啟用。紅框 3 揀專案。紅框 4 揀負責人。',
  },
  {
    title: '發佈連結',
    body: '「發佈連結」按「加一條連結」，揀這張表放在哪個網站，寫網址前半，例如 eventgogo-inquiry-。後面 4 位編號由系統產生。',
    image: '/images/form-tutorial/07-links.png',
    click: '紅框 1 按「發佈連結」。紅框 2 揀網站。紅框 3 寫網址前半。紅框 4 加一條連結。紅框 5 按「儲存」。',
  },
  {
    title: '儲存',
    body: '按「儲存」。儲存後才可以複製公開連結，或複製嵌入碼放到網站。右邊「客人會見到」是預覽，改完欄位可以即時對。未收過回覆的表，編輯頁頂部也可以按「刪除」。',
    image: '/images/form-tutorial/08-preview.png',
    click: '紅框 1 按「儲存」。紅框 2 是客人會見到的預覽。',
  },
];

export function FormBuildTutorialDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [zoomed, setZoomed] = useState<{ src: string; alt: string } | null>(null);
  const zoomedRef = useRef(zoomed);
  zoomedRef.current = zoomed;

  const closeZoom = () => setZoomed(null);

  useEffect(() => {
    if (!open) setZoomed(null);
  }, [open]);

  useEffect(() => {
    if (!zoomed) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeZoom();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [zoomed]);

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && zoomedRef.current) {
            closeZoom();
            return;
          }
          onOpenChange(next);
        }}
      >
        <DialogContent
          className="w-[min(960px,96vw)] max-w-none"
          onPointerDownOutside={(event) => {
            if (zoomedRef.current) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (zoomedRef.current) event.preventDefault();
          }}
          onFocusOutside={(event) => {
            if (zoomedRef.current) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (!zoomedRef.current) return;
            event.preventDefault();
            closeZoom();
          }}
        >
          <DialogHeader>
            <DialogTitle>教學</DialogTitle>
            <DialogDescription>
              由新增到客人可以填，跟住這個次序。每一步的圖用紅框標出要按的位置。按一下圖片可以放大。放大後按 Esc、點外面或右上角 X，只會關大圖。列表裡的「Event GoGo 活動查詢」已經建好，可以打開對照。
            </DialogDescription>
          </DialogHeader>
          <ol className="space-y-6">
            {STEPS.map((step, index) => (
              <li key={step.title} className="grid grid-cols-[1.75rem_1fr] gap-2">
                <span className="mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-sky-50 text-[13px] font-semibold text-sky-900">
                  {index + 1}
                </span>
                <div>
                  <h3 className="text-[14px] font-semibold text-slate-950">{step.title}</h3>
                  <p className="mt-1 text-[13px] leading-5 text-slate-700">{step.body}</p>
                  <button
                    type="button"
                    className="mt-2 block w-full cursor-zoom-in rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                    aria-label={`放大：${step.title}`}
                    onClick={() => setZoomed({ src: step.image, alt: step.click })}
                  >
                    <img
                      src={step.image}
                      alt={step.click}
                      className="w-full rounded-md border border-slate-200 bg-white"
                    />
                  </button>
                  <p className="mt-1.5 text-[12px] leading-5 text-slate-600">按一下圖片可以放大。放大後按 Esc、點外面或右上角 X 可關大圖。</p>
                  <p className="mt-1 text-[12px] leading-5 text-red-800">{step.click}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-3 text-[13px] leading-5 text-slate-700">
            <p>系統沒有「選了才出現下一題」。未定的日期和預算不要設必填，提示寫明可以留空。</p>
            <p className="mt-2">多選剔了必填，公開表格目前只顯示星號，不會阻止客人一個都不選。</p>
            <p className="mt-2">改完欄位、通知或連結，都要再按「儲存」。</p>
            <p className="mt-2">未收過回覆的表可以整張刪除。已經有客人送出的表，只可以停用，不可以刪除。</p>
          </div>
          <DialogFooter>
            <button
              type="button"
              className="inline-flex min-h-11 items-center rounded-md bg-slate-900 px-4 text-[14px] font-medium text-white hover:bg-slate-800"
              onClick={() => onOpenChange(false)}
            >
              關閉
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {zoomed ? createPortal(
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/80 p-6 pointer-events-auto"
          role="dialog"
          aria-modal="true"
          aria-label="放大圖片"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            if (event.target === event.currentTarget) closeZoom();
          }}
        >
          <button
            type="button"
            className="absolute right-4 top-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75"
            aria-label="關閉放大圖片"
            onClick={(event) => {
              event.stopPropagation();
              closeZoom();
            }}
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={zoomed.src}
            alt={zoomed.alt}
            className="max-h-full max-w-full object-contain"
            onClick={(event) => event.stopPropagation()}
          />
        </div>,
        document.body,
      ) : null}
    </>
  );
}
