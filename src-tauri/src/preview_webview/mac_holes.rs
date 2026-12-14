//! Holes in a page on macOS: the page's view is masked where the app draws its menus, and lets
//! the mouse through there to the app's own view, which lies under it. It also tells the app when
//! the mouse leaves it for the page.

use std::cell::{Cell, RefCell};
use std::ffi::{c_char, c_void, CStr};
use std::ptr::NonNull;
use std::sync::Once;

use objc2::ffi::{
    class_addMethod, objc_setAssociatedObject, object_getClass, OBJC_ASSOCIATION_RETAIN_NONATOMIC,
};
use objc2::rc::{Retained, Weak};
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{define_class, msg_send, sel, AnyThread, DefinedClass};
use objc2_app_kit::{
    NSEvent, NSEventMask, NSEventType, NSTrackingArea, NSTrackingAreaOptions, NSView,
};
use objc2_core_foundation::{CFRetained, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{CGMutablePath, CGPath};
use objc2_foundation::{NSObject, NSString};
use objc2_quartz_core::{kCAFillRuleEvenOdd, CAShapeLayer, CATransaction};

use super::layers::Hole;

/// The mask's name while a dialog is open over the page: all of the page lets the mouse through,
/// so a press around the dialog reaches the dialog's own backdrop.
const THROUGH: &str = "nyxs-through";

/// Larger than any window, so the mask holds while the page is resized.
const WIDE: f64 = 32_768.0;

/// Cuts `holes` in the page's `view`, or restores it whole with none. `through` lets the mouse
/// through the rest of the page too. Runs on the main thread.
///
/// # Safety
/// `view` is the live WKWebView of a page.
pub(super) unsafe fn cut(view: *mut c_void, holes: &[Hole], through: bool) {
    let Some(object) = (unsafe { view.cast::<AnyObject>().as_ref() }) else {
        return;
    };
    let view: &NSView = unsafe { &*(object as *const AnyObject).cast() };
    let Some(layer) = view.layer() else { return };
    let mask = (!holes.is_empty()).then(|| {
        let mask = CAShapeLayer::new();
        mask.setFillRule(unsafe { kCAFillRuleEvenOdd });
        mask.setPath(Some(&page_without(holes)));
        mask.setName(through.then(|| NSString::from_str(THROUGH)).as_deref());
        mask
    });
    if mask.is_some() {
        unsafe { let_the_mouse_through(object) };
    }
    CATransaction::begin();
    CATransaction::setDisableActions(true);
    unsafe { layer.setMask(mask.as_deref().map(|m| &**m)) };
    CATransaction::commit();
}

/// Makes the whole page let the mouse through, or only its holes again. Runs on the main thread.
///
/// # Safety
/// `view` is the live WKWebView of a page.
pub(super) unsafe fn set_through(view: *mut c_void, through: bool) {
    let Some(view) = (unsafe { view.cast::<NSView>().as_ref() }) else {
        return;
    };
    if let Some(mask) = view.layer().and_then(|layer| layer.mask()) {
        mask.setName(through.then(|| NSString::from_str(THROUGH)).as_deref());
    }
}

/// The page's area but for the holes, from its top-left corner.
fn page_without(holes: &[Hole]) -> CFRetained<CGPath> {
    let rect = |x, y, w, h| CGRect::new(CGPoint::new(x, y), CGSize::new(w, h));
    let page = CGMutablePath::new();
    unsafe {
        CGMutablePath::add_rect(Some(&page), std::ptr::null(), rect(0.0, 0.0, WIDE, WIDE));
    }
    // A mutable path is a path.
    let mut path: CFRetained<CGPath> = unsafe { CFRetained::cast_unchecked(page) };
    for h in holes {
        if !(h.width > 0.0 && h.height > 0.0) {
            continue;
        }
        // Core Graphics aborts on a corner larger than half a side.
        let radius = h.radius.clamp(0.0, h.width.min(h.height) / 2.0);
        let hole = CGMutablePath::new();
        unsafe {
            CGMutablePath::add_rounded_rect(
                Some(&hole),
                std::ptr::null(),
                rect(h.x, h.y, h.width, h.height),
                radius,
                radius,
            );
        }
        path = subtract(&path, &hole);
    }
    path
}

/// `path` without `hole`. Holes overlap (a menu and its submenu), which the even-odd rule alone
/// would fill again; macOS before 13 has no better way.
fn subtract(path: &CGPath, hole: &CGPath) -> CFRetained<CGPath> {
    type Subtract = unsafe extern "C" fn(&CGPath, &CGPath, bool) -> *mut CGPath;
    let found = unsafe {
        libc::dlsym(
            libc::RTLD_DEFAULT,
            c"CGPathCreateCopyBySubtractingPath".as_ptr(),
        )
    };
    if !found.is_null() {
        let cut = unsafe { std::mem::transmute::<*mut c_void, Subtract>(found)(path, hole, true) };
        if let Some(cut) = std::ptr::NonNull::new(cut) {
            return unsafe { CFRetained::from_raw(cut) };
        }
    }
    let both = CGMutablePath::new();
    unsafe {
        CGMutablePath::add_path(Some(&both), std::ptr::null(), Some(path));
        CGMutablePath::add_path(Some(&both), std::ptr::null(), Some(hole));
    }
    unsafe { CFRetained::cast_unchecked(both) }
}

const WEB_VIEW: &CStr = c"WKWebView";

/// Gives wry's web view class a `hitTest:` that says no in a hole: AppKit then asks the view under
/// it. The class has none of its own, so nothing is replaced, and a view with no holes answers as
/// always.
unsafe fn let_the_mouse_through(view: &AnyObject) {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        let Some(web_view) = AnyClass::get(WEB_VIEW) else {
            return;
        };
        // Wry's own class: observing a view (KVO) puts another one under it.
        let mut class = unsafe { object_getClass(view) }.cast_mut();
        while let Some(parent) = unsafe { class.as_ref() }.and_then(AnyClass::superclass) {
            if std::ptr::eq(parent, web_view) {
                break;
            }
            class = (parent as *const AnyClass).cast_mut();
        }
        let types: *const c_char = c"@@:{CGPoint=dd}".as_ptr();
        let imp: unsafe extern "C-unwind" fn(&AnyObject, Sel, CGPoint) -> *mut NSView = hit_test;
        let added = !class.is_null()
            && unsafe {
                class_addMethod(
                    class,
                    sel!(hitTest:),
                    std::mem::transmute::<
                        unsafe extern "C-unwind" fn(&AnyObject, Sel, CGPoint) -> *mut NSView,
                        Imp,
                    >(imp),
                    types,
                )
            }
            .as_bool();
        if !added {
            log::warn!("[preview] the page can't let the mouse through its holes");
        }
    });
}

unsafe extern "C-unwind" fn hit_test(this: &AnyObject, _: Sel, point: CGPoint) -> *mut NSView {
    let view: &NSView = unsafe { &*(this as *const AnyObject).cast() };
    if lets_through(view, point) {
        return std::ptr::null_mut();
    }
    match AnyClass::get(WEB_VIEW) {
        Some(web_view) => unsafe { msg_send![super(this, web_view), hitTest: point] },
        None => std::ptr::null_mut(),
    }
}

/// Whether the mouse at `point`, in the coordinates of what holds `view`, is in one of its holes.
fn lets_through(view: &NSView, point: CGPoint) -> bool {
    let Some(mask) = view.layer().and_then(|layer| layer.mask()) else {
        return false;
    };
    let Ok(mask) = Retained::downcast::<CAShapeLayer>(mask) else {
        return false;
    };
    if mask.name().is_some_and(|name| name.to_string() == THROUGH) {
        return true;
    }
    let Some(path) = mask.path() else {
        return false;
    };
    let mut at = view.convertPoint_fromView(point, unsafe { view.superview() }.as_deref());
    if !view.isFlipped() {
        at.y = view.bounds().size.height - at.y;
    }
    at.x >= 0.0
        && at.y >= 0.0
        && !unsafe { CGPath::contains_point(Some(&path), std::ptr::null(), at, true) }
}

/// A page and the app's own view under it.
struct Over {
    page: Weak<NSView>,
    app: Retained<NSView>,
}

thread_local! {
    static PAGES: RefCell<Vec<Over>> = const { RefCell::new(Vec::new()) };
    /// The app's view, while a button pressed in a hole is held.
    static PRESSED: RefCell<Option<Retained<NSView>>> = const { RefCell::new(None) };
}

/// The app's view, when `event` is in a hole of the page over it.
fn app_under(event: &NSEvent) -> Option<Retained<NSView>> {
    PAGES.with_borrow_mut(|pages| {
        pages.retain(|over| over.page.load().is_some());
        pages.iter().find_map(|over| {
            let page = over.page.load()?;
            let holder = unsafe { page.superview() }?;
            if page.isHidden() || page.window()?.windowNumber() != event.windowNumber() {
                return None;
            }
            let at = holder.convertPoint_fromView(event.locationInWindow(), None);
            let frame = page.frame();
            let over_page = at.x >= frame.origin.x
                && at.y >= frame.origin.y
                && at.x < frame.origin.x + frame.size.width
                && at.y < frame.origin.y + frame.size.height;
            (over_page && lets_through(&page, at)).then(|| over.app.clone())
        })
    })
}

/// Gives the app's view what the mouse does in a hole; true when it did. A press keeps the mouse
/// until the button is up, wherever it goes.
fn give_to_app(event: &NSEvent) -> bool {
    let kind = event.r#type();
    let down = matches!(
        kind,
        NSEventType::LeftMouseDown | NSEventType::RightMouseDown | NSEventType::OtherMouseDown
    );
    let up = matches!(
        kind,
        NSEventType::LeftMouseUp | NSEventType::RightMouseUp | NSEventType::OtherMouseUp
    );
    let app = if down || kind == NSEventType::ScrollWheel {
        app_under(event)
    } else {
        PRESSED.with_borrow(Clone::clone)
    };
    if down {
        PRESSED.set(app.clone());
    } else if up {
        PRESSED.set(None);
    }
    let Some(app) = app else { return false };
    if down {
        if let Some(window) = app.window() {
            window.makeFirstResponder(Some(&app));
        }
    }
    match kind {
        NSEventType::LeftMouseDown => app.mouseDown(event),
        NSEventType::LeftMouseDragged => app.mouseDragged(event),
        NSEventType::LeftMouseUp => app.mouseUp(event),
        NSEventType::RightMouseDown => app.rightMouseDown(event),
        NSEventType::RightMouseDragged => app.rightMouseDragged(event),
        NSEventType::RightMouseUp => app.rightMouseUp(event),
        NSEventType::OtherMouseDown => app.otherMouseDown(event),
        NSEventType::OtherMouseDragged => app.otherMouseDragged(event),
        NSEventType::OtherMouseUp => app.otherMouseUp(event),
        NSEventType::ScrollWheel => app.scrollWheel(event),
        _ => return false,
    }
    true
}

/// Looks at the app's mouse events before AppKit sends them on: it picks the view a press goes to
/// without asking `hitTest:` (macOS 27), so a press on a menu over the page went to the page.
fn watch_presses() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        let mask = NSEventMask::LeftMouseDown
            | NSEventMask::LeftMouseDragged
            | NSEventMask::LeftMouseUp
            | NSEventMask::RightMouseDown
            | NSEventMask::RightMouseDragged
            | NSEventMask::RightMouseUp
            | NSEventMask::OtherMouseDown
            | NSEventMask::OtherMouseDragged
            | NSEventMask::OtherMouseUp
            | NSEventMask::ScrollWheel;
        let watch = block2::RcBlock::new(|event: NonNull<NSEvent>| -> *mut NSEvent {
            if give_to_app(unsafe { event.as_ref() }) {
                std::ptr::null_mut()
            } else {
                event.as_ptr()
            }
        });
        let monitor =
            unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &watch) };
        // For as long as the app runs.
        std::mem::forget(monitor);
    });
}

struct PointerWatch {
    page: Weak<NSView>,
    entered: Box<dyn Fn()>,
    on_page: Cell<bool>,
}

define_class!(
    // SAFETY: NSObject asks nothing of its subclasses, and this one has no Drop.
    #[unsafe(super(NSObject))]
    #[name = "NyxsPagePointer"]
    #[ivars = PointerWatch]
    struct PagePointer;

    impl PagePointer {
        #[unsafe(method(mouseEntered:))]
        fn entered(&self, event: &NSEvent) {
            self.moved_to(event);
        }

        #[unsafe(method(mouseMoved:))]
        fn moved(&self, event: &NSEvent) {
            self.moved_to(event);
        }

        #[unsafe(method(mouseExited:))]
        fn exited(&self, _event: &NSEvent) {
            self.ivars().on_page.set(false);
        }
    }
);

impl PagePointer {
    /// Told once each time the mouse gets onto the page, from around it or from a hole in it.
    fn moved_to(&self, event: &NSEvent) {
        let watch = self.ivars();
        let Some(page) = watch.page.load() else {
            return;
        };
        let at = unsafe { page.superview() }.map_or(event.locationInWindow(), |holder| {
            holder.convertPoint_fromView(event.locationInWindow(), None)
        });
        let on_page = !page.isHidden() && !lets_through(&page, at);
        if on_page && !watch.on_page.get() {
            (watch.entered)();
        }
        watch.on_page.set(on_page);
    }
}

/// Follows the mouse over a page, a view of its own over the `app`'s: what it does in a hole goes
/// to the app, and `entered` is called when it goes onto the page. WebKit doesn't tell the app's
/// view of that, and ignores a mouse event made for it: what was under the mouse kept its tooltip.
/// Runs on the main thread.
///
/// # Safety
/// Both are live WKWebViews of the same window.
pub(super) unsafe fn watch_pointer(app: *mut c_void, page: *mut c_void, entered: Box<dyn Fn()>) {
    static KEY: u8 = 0;
    let (Some(app), Some(page)) = (unsafe { Retained::retain(app.cast::<NSView>()) }, unsafe {
        page.cast::<NSView>().as_ref()
    }) else {
        return;
    };
    watch_presses();
    PAGES.with_borrow_mut(|pages| {
        pages.push(Over {
            page: Weak::new(page),
            app,
        });
    });
    let owner = PagePointer::alloc().set_ivars(PointerWatch {
        page: Weak::new(page),
        entered,
        on_page: Cell::new(false),
    });
    let owner: Retained<PagePointer> = unsafe { msg_send![super(owner), init] };
    let area = unsafe {
        NSTrackingArea::initWithRect_options_owner_userInfo(
            NSTrackingArea::alloc(),
            CGRect::ZERO,
            NSTrackingAreaOptions::MouseEnteredAndExited
                | NSTrackingAreaOptions::MouseMoved
                | NSTrackingAreaOptions::ActiveInActiveApp
                | NSTrackingAreaOptions::InVisibleRect,
            Some(&owner),
            None,
        )
    };
    page.addTrackingArea(&area);
    // A tracking area doesn't keep its owner: the page does, for as long as it lives.
    unsafe {
        objc_setAssociatedObject(
            (page as *const NSView).cast_mut().cast(),
            (&raw const KEY).cast(),
            Retained::as_ptr(&owner).cast_mut().cast(),
            OBJC_ASSOCIATION_RETAIN_NONATOMIC,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hole(x: f64, y: f64, width: f64, height: f64) -> Hole {
        serde_json::from_value(serde_json::json!({
            "x": x, "y": y, "width": width, "height": height, "radius": 8.0
        }))
        .unwrap()
    }

    #[test]
    fn a_menu_and_its_submenu_stay_open_where_they_overlap() {
        let path = page_without(&[
            hole(10.0, 10.0, 100.0, 100.0),
            hole(90.0, 20.0, 100.0, 60.0),
            hole(300.0, 300.0, 10.0, 0.0),
        ]);
        let covered = |x, y| unsafe {
            CGPath::contains_point(Some(&path), std::ptr::null(), CGPoint::new(x, y), true)
        };
        assert!(covered(5.0, 5.0));
        assert!(!covered(50.0, 50.0));
        assert!(!covered(100.0, 50.0));
        assert!(!covered(150.0, 50.0));
        assert!(covered(250.0, 50.0));
        assert!(covered(305.0, 300.0));
        // A rounded corner is the page's.
        assert!(covered(10.5, 10.5));
    }
}
