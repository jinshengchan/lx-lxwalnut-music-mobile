import state from './state'
import DownloadTask = LX.Download.DownloadTask
import { saveDownloadTasks } from '@/utils/data/download'
import { throttle } from '@/utils'
import { AppState } from 'react-native'

// fork: 串行化任务持久化，避免并发 saveDownloadTasks 互相覆盖
// （core/download 的边听边存导出也依赖 persistTasks 的完成/失败语义）。
let pendingSave = Promise.resolve()
const persistTasks = () => {
  const write = pendingSave.then(() => saveDownloadTasks(state.tasks))
  pendingSave = write.catch(() => {})
  return write
}

const throttledSave = throttle(() => {
  void persistTasks().catch((error) => console.warn('[DOWNLOAD] persist failed', error))
}, 1000)

AppState.addEventListener('change', (next) => {
  if (next === 'active') return
  throttledSave.flush()
})

export default {
  persistTasks,
  setTasks(tasks: LX.Download.DownloadTask[]) {
    state.tasks = tasks
    global.app_event.download_list_changed()
  },
  addTask(task: DownloadTask) {
    state.tasks.unshift(task)
    global.app_event.download_list_changed()
    global.app_event.download_task_add(task)
    throttledSave()
  },
  updateTasksStatus(ids: string[], updatedFields: Partial<DownloadTask>) {
    let changed = false
    for (const id of ids) {
      const taskIndex = state.tasks.findIndex((t) => t.id === id)
      if (taskIndex > -1) {
        Object.assign(state.tasks[taskIndex], updatedFields)
        changed = true
        if (updatedFields.status) {
          global.app_event.download_status_update({
            id,
            status: updatedFields.status,
            errorMsg: updatedFields.errorMsg,
          })
        }
      }
    }
    if (changed) {
      global.app_event.download_list_changed()
      throttledSave()
    }
  },
  updateTask(id: string, updatedFields: Partial<DownloadTask>) {
    const taskIndex = state.tasks.findIndex((t) => t.id === id)
    if (taskIndex > -1) {
      Object.assign(state.tasks[taskIndex], updatedFields)
      if (Object.keys(updatedFields).some((key) => key !== 'progress')) {
        global.app_event.download_list_changed()
      }
      if (updatedFields.progress) {
        global.app_event.download_progress_update({ id, progress: updatedFields.progress })
      }
      if (updatedFields.status) {
        global.app_event.download_status_update({
          id,
          status: updatedFields.status,
          errorMsg: updatedFields.errorMsg,
        })
      }
      if (updatedFields.metadataStatus) {
        global.app_event.download_metadata_update({
          id,
          metadataStatus: updatedFields.metadataStatus,
        })
      }
      if (updatedFields.quality) {
        global.app_event.download_quality_update?.({ id, quality: updatedFields.quality })
      }
      throttledSave()
    }
  },
  removeTask(id: string) {
    const index = state.tasks.findIndex((t) => t.id === id)
    if (index > -1) {
      state.tasks.splice(index, 1)
      global.app_event.download_list_changed()
      throttledSave()
    }
  },
  removeTasks(ids: string[]) {
    if (ids.length === 0) return
    const idSet = new Set(ids)
    const before = state.tasks.length
    state.tasks = state.tasks.filter((t) => !idSet.has(t.id))
    if (state.tasks.length !== before) {
      global.app_event.download_list_changed()
      throttledSave()
    }
  },
  clearTasks() {
    state.tasks = []
    global.app_event.download_list_changed()
    throttledSave()
  },
}
